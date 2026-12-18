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
});
