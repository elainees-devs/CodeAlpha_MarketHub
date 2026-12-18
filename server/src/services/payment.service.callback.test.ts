import { paymentService } from "./payment.service";
import { prisma } from "../utils";

jest.mock("../utils", () => {
  const actual = jest.requireActual("../utils");

  return {
    ...actual,
    prisma: {
      payments: {
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      orders: {
        update: jest.fn(),
      },
      $transaction: jest.fn(),
    },
  };
});

describe("PaymentService.handleMpesaCallback", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("marks payment and order as completed/confirmed in one transaction on successful callback", async () => {
    (prisma.payments.findFirst as jest.Mock)
      .mockResolvedValueOnce({
        id: 17,
        order_id: 41,
        status: "PROCESSING",
        transaction_ref: "checkout-ref",
        orders: { total: { toString: () => "2250" } },
      })
      .mockResolvedValueOnce(null);

    const tx = {
      payments: {
        findUnique: jest.fn().mockResolvedValue({ id: 17, status: "PROCESSING" }),
        update: jest.fn().mockResolvedValue({ id: 17, status: "SUCCESS" }),
      },
      orders: {
        update: jest.fn().mockResolvedValue({ id: 41, status: "CONFIRMED" }),
      },
    };

    (prisma.$transaction as jest.Mock).mockImplementation((callback: (innerTx: typeof tx) => Promise<void>) => callback(tx));

    await paymentService.handleMpesaCallback({
      Body: {
        stkCallback: {
          CheckoutRequestID: "checkout-ref",
          ResultCode: 0,
          CallbackMetadata: {
            Item: [
              { Name: "Amount", Value: 2250 },
              { Name: "MpesaReceiptNumber", Value: "RCP123456" },
            ],
          },
        },
      },
    });

    expect(tx.payments.update).toHaveBeenCalledWith({
      where: { id: 17 },
      data: {
        status: "SUCCESS",
        transaction_ref: "checkout-ref",
        checkout_request_id: "checkout-ref",
        provider_reference: "RCP123456",
        paid_at: expect.any(Date),
        failure_reason: null,
      },
    });
    expect(tx.orders.update).toHaveBeenCalledWith({
      where: { id: 41 },
      data: { status: "CONFIRMED" },
    });
  });

  it("ignores a duplicate success callback after payment is already successful", async () => {
    (prisma.payments.findFirst as jest.Mock).mockResolvedValue({
      id: 17,
      order_id: 41,
      status: "SUCCESS",
      transaction_ref: "checkout-ref",
      orders: { total: { toString: () => "2250" } },
    });

    await paymentService.handleMpesaCallback({
      Body: {
        stkCallback: {
          CheckoutRequestID: "checkout-ref",
          ResultCode: 0,
          CallbackMetadata: {
            Item: [
              { Name: "Amount", Value: 2250 },
              { Name: "MpesaReceiptNumber", Value: "RCP123456" },
            ],
          },
        },
      },
    });

    expect(prisma.payments.update).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("marks payment as failed when callback result code indicates failure", async () => {
    (prisma.payments.findFirst as jest.Mock).mockResolvedValue({
      id: 19,
      order_id: 51,
      status: "PROCESSING",
      transaction_ref: "checkout-fail",
      orders: { total: { toString: () => "1500" } },
    });

    await paymentService.handleMpesaCallback({
      Body: {
        stkCallback: {
          CheckoutRequestID: "checkout-fail",
          ResultCode: 1,
          ResultDesc: "Request cancelled",
        },
      },
    });

    expect(prisma.payments.update).toHaveBeenCalledWith({
      where: { id: 19 },
      data: { status: "FAILED", failure_reason: "Request cancelled" },
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("maps result code 1032 to CANCELLED", async () => {
    (prisma.payments.findFirst as jest.Mock).mockResolvedValue({
      id: 20,
      order_id: 52,
      status: "PROCESSING",
      transaction_ref: "checkout-cancelled",
      orders: { total: { toString: () => "1500" } },
    });

    await paymentService.handleMpesaCallback({
      Body: {
        stkCallback: {
          CheckoutRequestID: "checkout-cancelled",
          ResultCode: 1032,
          ResultDesc: "Request cancelled by user",
        },
      },
    });

    expect(prisma.payments.update).toHaveBeenCalledWith({
      where: { id: 20 },
      data: { status: "CANCELLED", failure_reason: "Request cancelled by user" },
    });
  });

  it("maps result code 1037 to UNKNOWN", async () => {
    (prisma.payments.findFirst as jest.Mock).mockResolvedValue({
      id: 22,
      order_id: 54,
      status: "PROCESSING",
      transaction_ref: "checkout-timeout",
      orders: { total: { toString: () => "1500" } },
    });

    await paymentService.handleMpesaCallback({
      Body: {
        stkCallback: {
          CheckoutRequestID: "checkout-timeout",
          ResultCode: 1037,
          ResultDesc: "No response from user",
        },
      },
    });

    expect(prisma.payments.update).toHaveBeenCalledWith({
      where: { id: 22 },
      data: { status: "UNKNOWN", failure_reason: "No response from user" },
    });
  });

  it("rejects callbacks with missing checkout request id", async () => {
    await expect(
      paymentService.handleMpesaCallback({ Body: { stkCallback: { ResultCode: 0 } } }),
    ).rejects.toThrow("Invalid M-Pesa callback");
  });

  it("rejects callbacks when the matching payment does not exist", async () => {
    (prisma.payments.findFirst as jest.Mock).mockResolvedValue(null);

    await expect(
      paymentService.handleMpesaCallback({
        Body: {
          stkCallback: {
            CheckoutRequestID: "missing-checkout",
            ResultCode: 0,
          },
        },
      }),
    ).rejects.toThrow("M-Pesa payment not found");
  });

  it("rejects callback amount mismatches", async () => {
    (prisma.payments.findFirst as jest.Mock).mockResolvedValue({
      id: 21,
      order_id: 63,
      status: "PROCESSING",
      transaction_ref: "checkout-mismatch",
      orders: { total: { toString: () => "1200" } },
    });

    await expect(
      paymentService.handleMpesaCallback({
        Body: {
          stkCallback: {
            CheckoutRequestID: "checkout-mismatch",
            ResultCode: 0,
            CallbackMetadata: {
              Item: [{ Name: "Amount", Value: 1 }],
            },
          },
        },
      }),
    ).rejects.toThrow("M-Pesa callback amount does not match the order total");

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("rejects successful callbacks without an M-Pesa receipt number", async () => {
    (prisma.payments.findFirst as jest.Mock).mockResolvedValue({
      id: 21,
      order_id: 63,
      status: "PROCESSING",
      transaction_ref: "checkout-no-receipt",
      orders: { total: { toString: () => "1200" } },
    });

    await expect(
      paymentService.handleMpesaCallback({
        Body: {
          stkCallback: {
            CheckoutRequestID: "checkout-no-receipt",
            ResultCode: 0,
            CallbackMetadata: {
              Item: [{ Name: "Amount", Value: 1200 }],
            },
          },
        },
      }),
    ).rejects.toThrow("M-Pesa callback is missing the receipt number");

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("rejects duplicate receipt numbers to prevent double-processing", async () => {
    (prisma.payments.findFirst as jest.Mock)
      .mockResolvedValueOnce({
        id: 21,
        order_id: 63,
        status: "PROCESSING",
        transaction_ref: "checkout-duplicate-receipt",
        orders: { total: { toString: () => "1200" } },
      })
      .mockResolvedValueOnce({
        id: 99,
        provider_reference: "RCP123456",
      });

    await expect(
      paymentService.handleMpesaCallback({
        Body: {
          stkCallback: {
            CheckoutRequestID: "checkout-duplicate-receipt",
            ResultCode: 0,
            CallbackMetadata: {
              Item: [
                { Name: "Amount", Value: 1200 },
                { Name: "MpesaReceiptNumber", Value: "RCP123456" },
              ],
            },
          },
        },
      }),
    ).rejects.toThrow("M-Pesa receipt has already been processed");

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("avoids a second success write when payment is settled by a concurrent worker", async () => {
    (prisma.payments.findFirst as jest.Mock)
      .mockResolvedValueOnce({
        id: 31,
        order_id: 70,
        status: "PROCESSING",
        transaction_ref: "checkout-race",
        orders: { total: { toString: () => "1200" } },
      })
      .mockResolvedValueOnce(null);

    const tx = {
      payments: {
        findUnique: jest.fn().mockResolvedValue({ id: 31, status: "SUCCESS" }),
        update: jest.fn(),
      },
      orders: {
        update: jest.fn(),
      },
    };

    (prisma.$transaction as jest.Mock).mockImplementation((callback: (innerTx: typeof tx) => Promise<void>) => callback(tx));

    await paymentService.handleMpesaCallback({
      Body: {
        stkCallback: {
          CheckoutRequestID: "checkout-race",
          ResultCode: 0,
          CallbackMetadata: {
            Item: [
              { Name: "Amount", Value: 1200 },
              { Name: "MpesaReceiptNumber", Value: "RCP999000" },
            ],
          },
        },
      },
    });

    expect(tx.payments.update).not.toHaveBeenCalled();
    expect(tx.orders.update).not.toHaveBeenCalled();
  });

  it("accepts callbacks when the stored checkout_request_id matches the callback reference", async () => {
    (prisma.payments.findFirst as jest.Mock)
      .mockResolvedValueOnce({
        id: 41,
        order_id: 71,
        status: "PROCESSING",
        transaction_ref: "internal-uuid",
        checkout_request_id: "ws_CO_123",
        orders: { total: { toString: () => "2500" } },
      })
      .mockResolvedValueOnce(null);

    const tx = {
      payments: {
        findUnique: jest.fn().mockResolvedValue({ id: 41, status: "PROCESSING" }),
        update: jest.fn().mockResolvedValue({ id: 41, status: "SUCCESS" }),
      },
      orders: {
        update: jest.fn().mockResolvedValue({ id: 71, status: "CONFIRMED" }),
      },
    };

    (prisma.$transaction as jest.Mock).mockImplementation((callback: (innerTx: typeof tx) => Promise<void>) => callback(tx));

    await paymentService.handleMpesaCallback({
      Body: {
        stkCallback: {
          CheckoutRequestID: "ws_CO_123",
          ResultCode: 0,
          CallbackMetadata: {
            Item: [
              { Name: "Amount", Value: 2500 },
              { Name: "MpesaReceiptNumber", Value: "RCP777888" },
            ],
          },
        },
      },
    });

    expect(tx.payments.update).toHaveBeenCalledWith({
      where: { id: 41 },
      data: expect.objectContaining({
        status: "SUCCESS",
        transaction_ref: "ws_CO_123",
        checkout_request_id: "ws_CO_123",
      }),
    });
  });
});
