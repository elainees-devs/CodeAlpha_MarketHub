import { UpdatePaymentSchema } from "../schemas/payment.schema";

jest.mock("../utils", () => {
  const mockPrisma: any = {
    payments: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    orders: {
      update: jest.fn(),
    },
    $transaction: jest.fn(),
    $queryRaw: jest.fn(),
  };

  class ApiError extends Error {
    statusCode: number;
    constructor(statusCode: number, message: string) {
      super(message);
      this.statusCode = statusCode;
    }
  }

  return {
    prisma: mockPrisma,
    ApiError,
    PAYMENT_STATUS: [
      "PENDING", "PROCESSING", "UNKNOWN", "SUCCESS", "COMPLETED",
      "FAILED", "REFUNDED", "CANCELLED",
    ],
    PAYMENT_PROVIDERS: ["MPESA", "STRIPE", "PAYPAL", "COD"],
  };
});

jest.mock("./auditLog.service", () => ({
  auditLogService: { createAuditLog: jest.fn() },
}));

import { prisma as prismaClient } from "../utils";
import { paymentService } from "./payment.service";

const mockPrisma: any = prismaClient;

describe("Payment integrity Task 2", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("rejects SUCCESS in generic payment updates", () => {
    expect(UpdatePaymentSchema.safeParse({ status: "SUCCESS" }).success).toBe(false);
  });

  it("allows only legitimate refund status in generic updates", () => {
    expect(UpdatePaymentSchema.safeParse({ status: "REFUNDED" }).success).toBe(true);
  });

  it("defends the update service against SUCCESS status", async () => {
    mockPrisma.payments.findUnique.mockResolvedValue({
      id: 10,
      provider: "MPESA",
      status: "PROCESSING",
      transaction_ref: "checkout-10",
      orders: { user_id: 7 },
    });

    await expect(
      paymentService.updatePayment(10, { status: "REFUNDED" }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it("cannot downgrade an already successful payment", async () => {
    mockPrisma.payments.findUnique.mockResolvedValue({
      id: 11,
      provider: "MPESA",
      status: "SUCCESS",
    });

    await expect(paymentService.failPayment(11)).rejects.toMatchObject({ statusCode: 409 });
    expect(mockPrisma.payments.update).not.toHaveBeenCalled();
  });

  it("preserves COD operational failure handling", async () => {
    mockPrisma.payments.findUnique.mockResolvedValue({
      id: 12,
      provider: "COD",
      status: "PENDING",
    });
    mockPrisma.payments.update.mockResolvedValue({
      id: 12,
      order_id: 19,
      customer_id: 6,
      provider: "COD",
      amount: { toNumber: () => 100 },
      status: "FAILED",
      transaction_ref: "COD-19-test",
      attempt_count: 1,
      created_at: new Date(),
    });

    await expect(paymentService.failPayment(12)).resolves.toMatchObject({ status: "FAILED" });
  });

  it("rejects a callback without a checkout request reference", async () => {
    await expect(paymentService.handleMpesaCallback({
      Body: { stkCallback: { ResultCode: 0, ResultDesc: "Success" } },
    })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("accepts a complete valid callback and confirms once", async () => {
    const tx = {
      payments: {
        findUnique: jest.fn()
          .mockResolvedValueOnce({
            id: 13,
            order_id: 20,
            customer_id: 7,
            provider: "MPESA",
            currency: "KES",
            amount: "100.00",
            status: "PROCESSING",
            transaction_ref: "checkout-13",
            checkout_request_id: "checkout-13",
            orders: { user_id: 7, total: "100.00" },
          })
          .mockResolvedValueOnce({ id: 13, status: "PROCESSING" }),
        findFirst: jest.fn().mockResolvedValue(null),
        update: jest.fn().mockResolvedValue({ id: 13, status: "SUCCESS" }),
      },
      orders: { update: jest.fn().mockResolvedValue({ id: 20, status: "CONFIRMED" }) },
      $queryRaw: jest.fn(),
    };

    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<void>) => callback(tx));
    mockPrisma.payments.findFirst.mockResolvedValue({
      id: 13,
      order_id: 20,
      customer_id: 7,
      provider: "MPESA",
      status: "PROCESSING",
      transaction_ref: "checkout-13",
      checkout_request_id: "checkout-13",
      orders: { user_id: 7, total: "100.00" },
    });

    await expect(paymentService.handleMpesaCallback({
      Body: { stkCallback: {
        CheckoutRequestID: "checkout-13",
        ResultCode: 0,
        ResultDesc: "Success",
        CallbackMetadata: { Item: [
          { Name: "Amount", Value: 100 },
          { Name: "MpesaReceiptNumber", Value: "RPT-13" },
        ] },
      } },
    })).resolves.toBeUndefined();

    expect(tx.payments.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 13 },
      data: expect.objectContaining({ status: "SUCCESS", provider_reference: "RPT-13" }),
    }));
  });

  it("does not update an already successful callback twice", async () => {
    const tx = {
      payments: {
        findUnique: jest.fn()
          .mockResolvedValueOnce({
            id: 14,
            order_id: 21,
            customer_id: 8,
            provider: "MPESA",
            currency: "KES",
            amount: "150.00",
            status: "SUCCESS",
            transaction_ref: "checkout-14",
            checkout_request_id: "checkout-14",
            orders: { user_id: 8, total: "150.00" },
          })
          .mockResolvedValueOnce({ id: 14, status: "SUCCESS" }),
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      orders: { update: jest.fn() },
      $queryRaw: jest.fn(),
    };

    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<void>) => callback(tx));
    mockPrisma.payments.findFirst.mockResolvedValue({
      id: 14,
      order_id: 21,
      customer_id: 8,
      provider: "MPESA",
      status: "SUCCESS",
      transaction_ref: "checkout-14",
      checkout_request_id: "checkout-14",
      orders: { user_id: 8, total: "150.00" },
    });

    await paymentService.handleMpesaCallback({
      Body: { stkCallback: {
        CheckoutRequestID: "checkout-14",
        ResultCode: 0,
        CallbackMetadata: { Item: [
          { Name: "Amount", Value: 150 },
          { Name: "MpesaReceiptNumber", Value: "RPT-14" },
        ] },
      } },
    });

    expect(tx.payments.update).not.toHaveBeenCalled();
    expect(tx.orders.update).not.toHaveBeenCalled();
  });
});
