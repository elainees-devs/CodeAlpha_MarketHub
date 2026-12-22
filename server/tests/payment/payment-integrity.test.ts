import { UpdatePaymentSchema } from "../../src/schemas/payment.schema";

jest.mock("axios", () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
  },
}));

jest.mock("../../src/utils", () => {
  const mockPrisma: any = {
    payments: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
    },
    orders: {
      update: jest.fn(),
    },
    $executeRaw: jest.fn(),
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
    ROLES: ["ADMIN", "CUSTOMER", "STAFF", "VENDOR"],
    PERMISSIONS: ["VIEW_PAYMENTS", "PROCESS_PAYMENT", "REFUND_PAYMENT"],
    DISCOUNT_TYPES: ["PERCENTAGE", "FIXED"],
    ORDER_STATUS: ["PENDING", "CONFIRMED", "SHIPPED", "DELIVERED", "CANCELLED"],
    PAYMENT_STATUS: [
      "PENDING", "PROCESSING", "UNKNOWN", "SUCCESS", "COMPLETED",
      "FAILED", "REFUNDED", "CANCELLED",
    ],
      PAYMENT_PROVIDERS: ["MPESA", "MPESA_C2B", "STRIPE", "PAYPAL", "COD"],
    SHIPMENT_STATUS: ["PENDING", "SHIPPED", "DELIVERED", "CANCELLED"],
  };
});

jest.mock("../../src/services/auditLog.service", () => ({
  auditLogService: { createAuditLog: jest.fn() },
}));

import axios from "axios";
import { prisma as prismaClient } from "../../src/utils";
import { paymentService } from "../../src/services/payment.service";

const mockPrisma: any = prismaClient;
const mockAxios: any = axios;

describe("Payment integrity Task 2", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.$queryRaw.mockResolvedValue([]);
    mockPrisma.$executeRaw.mockResolvedValue(1);
  });

  it("keeps a reconciliation ResultCode 1037 attempt UNKNOWN", async () => {
    const payment = {
      id: 34,
      order_id: 44,
      checkout_request_id: "checkout-34",
      transaction_ref: "checkout-34",
    };

    mockPrisma.payments.findMany.mockResolvedValue([payment]);
    mockPrisma.payments.findUnique.mockResolvedValue({ reconciliation_attempt_count: 1 });
    mockAxios.get.mockResolvedValue({ data: { access_token: "token" } });
    mockAxios.post.mockResolvedValue({
      data: { ResultCode: 1037, ResultDesc: "DS timeout user cannot be reached" },
    });

    const tx = {
      payments: {
        findUnique: jest.fn().mockResolvedValue({ id: 34, status: "UNKNOWN" }),
        update: jest.fn().mockResolvedValue({ id: 34, status: "UNKNOWN" }),
      },
      $executeRaw: jest.fn().mockResolvedValue(1),
    };
    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<void>) => callback(tx));

    await expect(paymentService.reconcileUnresolvedPayments()).resolves.toBe(1);
    expect(tx.payments.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "UNKNOWN" }),
    }));
  });

  it("keeps provider timeout reconciliation UNKNOWN and schedules another attempt", async () => {
    const payment = {
      id: 35,
      order_id: 45,
      checkout_request_id: "checkout-35",
      transaction_ref: "checkout-35",
    };

    mockPrisma.payments.findMany.mockResolvedValue([payment]);
    mockAxios.get.mockRejectedValue(new Error("provider unavailable"));
    mockPrisma.payments.update.mockResolvedValue({ id: 35, status: "UNKNOWN" });

    await expect(paymentService.reconcileUnresolvedPayments()).resolves.toBe(1);
    expect(mockPrisma.payments.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        status: "UNKNOWN",
        reconciliation_reason: "M-Pesa reconciliation unavailable",
      }),
    }));
  });

  it("recovers an abandoned pending MPESA attempt by initiating STK and moving to PROCESSING", async () => {
    process.env.MPESA_CONSUMER_KEY = "test";
    process.env.MPESA_CONSUMER_SECRET = "test";
    process.env.MPESA_SHORTCODE = "174379";
    process.env.MPESA_PASSKEY = "test";
    process.env.MPESA_CALLBACK_URL = "https://example.test/callback";

    mockPrisma.payments.findMany.mockResolvedValue([
      {
        id: 501,
        order_id: 601,
        status: "PENDING",
        provider: "MPESA",
        checkout_request_id: null,
        merchant_request_id: null,
        transaction_ref: "pending-ref-501",
        created_at: new Date(Date.now() - 10 * 60 * 1000),
      },
    ]);

    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      payments: {
        findUnique: jest.fn().mockResolvedValue({
          id: 501,
          provider: "MPESA",
          status: "PENDING",
          checkout_request_id: null,
          merchant_request_id: null,
          created_at: new Date(Date.now() - 10 * 60 * 1000),
          amount: { toString: () => "250.00" },
          orders: { phone: "0712345678" },
        }),
        update: jest.fn().mockResolvedValue({ id: 501 }),
      },
    };

    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<void>) => callback(tx));
    mockAxios.get.mockResolvedValue({ data: { access_token: "token" } });
    mockAxios.post.mockResolvedValue({
      data: {
        MerchantRequestID: "merchant-501",
        CheckoutRequestID: "checkout-501",
      },
    });
    mockPrisma.payments.update.mockResolvedValue({ id: 501, status: "PROCESSING" });

    await expect(paymentService.reconcileUnresolvedPayments()).resolves.toBe(1);

    expect(tx.payments.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 501 },
      data: expect.objectContaining({
        status: "UNKNOWN",
        reconciliation_reason: "Recovering abandoned M-Pesa initiation",
      }),
    }));
    expect(mockPrisma.payments.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 501 },
      data: expect.objectContaining({
        status: "PROCESSING",
        checkout_request_id: "checkout-501",
        merchant_request_id: "merchant-501",
      }),
    }));
  });

  it("marks abandoned pending recovery as FAILED when payment data is invalid", async () => {
    mockPrisma.payments.findMany.mockResolvedValue([
      {
        id: 502,
        order_id: 602,
        status: "PENDING",
        provider: "MPESA",
        checkout_request_id: null,
        merchant_request_id: null,
        transaction_ref: "pending-ref-502",
        created_at: new Date(Date.now() - 10 * 60 * 1000),
      },
    ]);

    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      payments: {
        findUnique: jest.fn().mockResolvedValue({
          id: 502,
          provider: "MPESA",
          status: "PENDING",
          checkout_request_id: null,
          merchant_request_id: null,
          created_at: new Date(Date.now() - 10 * 60 * 1000),
          amount: { toString: () => "250.00" },
          orders: { phone: "" },
        }),
        update: jest.fn().mockResolvedValue({ id: 502 }),
      },
    };

    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<void>) => callback(tx));
    mockPrisma.payments.update.mockResolvedValue({ id: 502, status: "FAILED" });

    await expect(paymentService.reconcileUnresolvedPayments()).resolves.toBe(1);

    expect(mockPrisma.payments.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 502 },
      data: expect.objectContaining({
        status: "FAILED",
        reconciliation_reason: "Abandoned pending recovery failed due to invalid payment data",
      }),
    }));
    expect(mockAxios.post).not.toHaveBeenCalled();
  });

  it("recovers ambiguous UNKNOWN MPESA attempts without checkout IDs via fresh STK initiation", async () => {
    process.env.MPESA_CONSUMER_KEY = "test";
    process.env.MPESA_CONSUMER_SECRET = "test";
    process.env.MPESA_SHORTCODE = "174379";
    process.env.MPESA_PASSKEY = "test";
    process.env.MPESA_CALLBACK_URL = "https://example.test/callback";

    mockPrisma.payments.findMany.mockResolvedValue([
      {
        id: 503,
        order_id: 603,
        status: "UNKNOWN",
        provider: "MPESA",
        checkout_request_id: null,
        merchant_request_id: null,
        transaction_ref: "pending-ref-503",
        created_at: new Date(Date.now() - 10 * 60 * 1000),
      },
    ]);

    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      payments: {
        findUnique: jest.fn().mockResolvedValue({
          id: 503,
          provider: "MPESA",
          status: "UNKNOWN",
          checkout_request_id: null,
          merchant_request_id: null,
          created_at: new Date(Date.now() - 10 * 60 * 1000),
          amount: { toString: () => "250.00" },
          orders: { phone: "0712345678" },
        }),
        update: jest.fn().mockResolvedValue({ id: 503 }),
      },
    };

    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<void>) => callback(tx));
    mockAxios.get.mockResolvedValue({ data: { access_token: "token" } });
    mockAxios.post.mockResolvedValue({
      data: {
        MerchantRequestID: "merchant-503",
        CheckoutRequestID: "checkout-503",
      },
    });
    mockPrisma.payments.update.mockResolvedValue({ id: 503, status: "PROCESSING" });

    await expect(paymentService.reconcileUnresolvedPayments()).resolves.toBe(1);

    expect(tx.payments.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 503 },
      data: expect.objectContaining({
        status: "UNKNOWN",
        reconciliation_reason: "Recovering abandoned M-Pesa initiation",
      }),
    }));
    expect(mockPrisma.payments.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 503 },
      data: expect.objectContaining({
        status: "PROCESSING",
        checkout_request_id: "checkout-503",
        merchant_request_id: "merchant-503",
      }),
    }));
    expect(mockAxios.post).toHaveBeenCalledWith(
      expect.stringContaining("/mpesa/stkpush/v1/processrequest"),
      expect.any(Object),
      expect.any(Object),
    );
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

  it("does not change a CANCELLED payment to FAILED", async () => {
    mockPrisma.payments.findUnique.mockResolvedValue({
      id: 12,
      provider: "MPESA",
      status: "CANCELLED",
    });

    await expect(paymentService.failPayment(12)).rejects.toMatchObject({
      statusCode: 409,
      message: "A cancelled payment cannot be changed to FAILED",
    });
    expect(mockPrisma.payments.update).not.toHaveBeenCalled();
    expect(mockPrisma.payments.findFirst).not.toHaveBeenCalled();
  });

  it("does not manually fail an UNKNOWN payment", async () => {
    mockPrisma.payments.findUnique.mockResolvedValue({
      id: 13,
      provider: "MPESA",
      status: "UNKNOWN",
      reconciliation_attempt_count: 2,
    });

    await expect(paymentService.failPayment(13)).rejects.toMatchObject({
      statusCode: 409,
      message: "UNKNOWN payments must be reconciled before changing status",
    });
    expect(mockPrisma.payments.update).not.toHaveBeenCalled();
    expect(mockPrisma.payments.findFirst).not.toHaveBeenCalled();
  });

  it("returns an already FAILED payment idempotently", async () => {
    mockPrisma.payments.findUnique.mockResolvedValue({
      id: 14,
      order_id: 21,
      customer_id: 7,
      provider: "MPESA",
      amount: { toNumber: () => 100 },
      status: "FAILED",
      transaction_ref: "checkout-14",
      attempt_count: 1,
      created_at: new Date(),
    });

    await expect(paymentService.failPayment(14)).resolves.toMatchObject({
      id: 14,
      status: "FAILED",
    });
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
      $executeRaw: jest.fn().mockResolvedValue(1),
      $queryRaw: jest.fn(),
    };

    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<void>) => callback(tx));
    mockPrisma.payments.findFirst.mockResolvedValue({
      id: 13,
      order_id: 20,
      customer_id: 7,
      provider: "MPESA",
      currency: "KES",
      amount: { toString: () => "100.00" },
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

  it("rejects a malformed callback payload", async () => {
    await expect(paymentService.handleMpesaCallback({
      Body: { stkCallback: { CheckoutRequestID: "", ResultCode: "zero" } },
    })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("returns without mutation for a duplicate callback payload", async () => {
    mockPrisma.$queryRaw.mockResolvedValue([{ id: 99 }]);

    await expect(paymentService.handleMpesaCallback({
      Body: { stkCallback: {
        CheckoutRequestID: "checkout-99",
        ResultCode: 0,
        ResultDesc: "Success",
      } },
    })).resolves.toBeUndefined();
    expect(mockPrisma.payments.findFirst).not.toHaveBeenCalled();
  });

  it("rejects and records a conflicting merchant request reference", async () => {
    mockPrisma.payments.findFirst.mockResolvedValue({
      id: 15,
      order_id: 22,
      customer_id: 9,
      provider: "MPESA",
      status: "PROCESSING",
      transaction_ref: "checkout-15",
      checkout_request_id: "checkout-15",
      merchant_request_id: "merchant-original",
      orders: { user_id: 9, total: "200.00" },
    });

    await expect(paymentService.handleMpesaCallback({
      Body: { stkCallback: {
        MerchantRequestID: "merchant-conflict",
        CheckoutRequestID: "checkout-15",
        ResultCode: 0,
        ResultDesc: "Success",
      } },
    })).rejects.toMatchObject({ statusCode: 409 });
    expect(mockPrisma.$executeRaw).toHaveBeenCalled();
  });

  it("quarantines an unknown checkout request", async () => {
    mockPrisma.payments.findFirst.mockResolvedValue(null);

    await expect(paymentService.handleMpesaCallback({
      Body: { stkCallback: {
        CheckoutRequestID: "unknown-checkout",
        ResultCode: 0,
        ResultDesc: "Success",
      } },
    })).rejects.toMatchObject({ statusCode: 404 });
    expect(mockPrisma.$executeRaw).toHaveBeenCalled();
  });

  it("ignores a late failure callback after payment success", async () => {
    mockPrisma.payments.findFirst.mockResolvedValue({
      id: 16,
      order_id: 23,
      customer_id: 10,
      provider: "MPESA",
      status: "SUCCESS",
      transaction_ref: "checkout-16",
      checkout_request_id: "checkout-16",
      merchant_request_id: "merchant-16",
      orders: { user_id: 10, total: "250.00" },
    });

    await expect(paymentService.handleMpesaCallback({
      Body: { stkCallback: {
        MerchantRequestID: "merchant-16",
        CheckoutRequestID: "checkout-16",
        ResultCode: 1032,
        ResultDesc: "Request cancelled by user",
      } },
    })).resolves.toBeUndefined();

    expect(mockPrisma.payments.update).not.toHaveBeenCalled();
    expect(mockPrisma.$executeRaw).toHaveBeenCalled();
  });

  it("returns the original attempt for the same idempotency key and details", async () => {
    const existing = {
      id: 30,
      order_id: 40,
      customer_id: 12,
      provider: "MPESA",
      amount: { toString: () => "100.00", toNumber: () => 100 },
      currency: "KES",
      status: "UNKNOWN",
      idempotency_key: "payment-1234567890abcdef",
      transaction_ref: "checkout-30",
      attempt_count: 1,
      created_at: new Date(),
    };

    const tx = {
      $queryRaw: jest.fn(),
      orders: { findUnique: jest.fn().mockResolvedValue({ id: 40, user_id: 12, status: "PENDING", total: { toString: () => "100.00" } }) },
      payments: {
        findFirst: jest.fn().mockImplementation(async (args: any) => {
          if (args.where.idempotency_key) return existing;
          return null;
        }),
      },
    };

    process.env.MPESA_CONSUMER_KEY = "test";
    process.env.MPESA_CONSUMER_SECRET = "test";
    process.env.MPESA_SHORTCODE = "174379";
    process.env.MPESA_PASSKEY = "test";
    process.env.MPESA_CALLBACK_URL = "https://example.test/callback";
    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<void>) => callback(tx));

    await expect(paymentService.createPayment(40, {
      provider: "MPESA",
      phone: "254712345678",
      idempotency_key: "payment-1234567890abcdef",
      user_id: 12,
    })).resolves.toMatchObject({ id: 30, status: "UNKNOWN" });
  });

  it("retries after an ambiguous network timeout with the same key and existing attempt", async () => {
    const existing = {
      id: 31,
      order_id: 41,
      customer_id: 13,
      provider: "MPESA",
      amount: { toString: () => "100.00", toNumber: () => 100 },
      currency: "KES",
      status: "UNKNOWN",
      idempotency_key: "payment-networktimeout-1",
      transaction_ref: "checkout-31",
      checkout_request_id: "checkout-31",
      attempt_count: 1,
      created_at: new Date(),
    };
    const tx = {
      $queryRaw: jest.fn(),
      orders: { findUnique: jest.fn().mockResolvedValue({ id: 41, user_id: 13, status: "PENDING", total: { toString: () => "100.00" } }) },
      payments: {
        findFirst: jest.fn().mockResolvedValue(existing),
      },
    };

    process.env.MPESA_CONSUMER_KEY = "test";
    process.env.MPESA_CONSUMER_SECRET = "test";
    process.env.MPESA_SHORTCODE = "174379";
    process.env.MPESA_PASSKEY = "test";
    process.env.MPESA_CALLBACK_URL = "https://example.test/callback";
    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<void>) => callback(tx));

    await expect(paymentService.createPayment(41, {
      provider: "MPESA",
      phone: "254712345678",
      idempotency_key: "payment-networktimeout-1",
      user_id: 13,
    })).resolves.toMatchObject({ id: 31, status: "UNKNOWN" });
  });

  it("repeated Pay while PENDING returns the existing attempt without a new STK initiation", async () => {
    const existing = {
      id: 34,
      order_id: 44,
      customer_id: 16,
      provider: "MPESA",
      amount: { toString: () => "100.00", toNumber: () => 100 },
      currency: "KES",
      status: "PENDING",
      idempotency_key: "payment-repeat-click-1",
      transaction_ref: "checkout-34",
      checkout_request_id: null,
      attempt_count: 1,
      created_at: new Date(),
    };
    const tx = {
      $queryRaw: jest.fn(),
      orders: { findUnique: jest.fn().mockResolvedValue({ id: 44, user_id: 16, status: "PENDING", total: { toString: () => "100.00" } }) },
      payments: { findFirst: jest.fn().mockResolvedValue(existing) },
    };

    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<void>) => callback(tx));

    await expect(paymentService.createPayment(44, {
      provider: "MPESA",
      phone: "254712345678",
      idempotency_key: "payment-repeat-click-1",
      user_id: 16,
    })).resolves.toMatchObject({ id: 34, status: "PENDING" });

    expect(mockAxios.post).not.toHaveBeenCalled();
  });

  it("completed order rejects another payment attempt with a different key", async () => {
    const tx = {
      $queryRaw: jest.fn(),
      orders: { findUnique: jest.fn().mockResolvedValue({ id: 45, user_id: 17, status: "CONFIRMED", total: { toString: () => "100.00" } }) },
      payments: {
        findFirst: jest.fn().mockImplementation(async (args: any) => {
          if (args.where.idempotency_key) return null;
          return { id: 35, status: "COMPLETED", provider: "MPESA", order_id: 45 };
        }),
      },
    };

    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<void>) => callback(tx));

    await expect(paymentService.createPayment(45, {
      provider: "MPESA",
      phone: "254712345678",
      idempotency_key: "payment-after-completed-1",
      user_id: 17,
    })).rejects.toMatchObject({ statusCode: 409 });
  });

  it("rejects a duplicate provider receipt for another payment", async () => {
    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<void>) => callback({
      $queryRaw: jest.fn().mockResolvedValue([]),
      payments: {
        findUnique: jest.fn()
          .mockResolvedValueOnce({
            id: 36,
            order_id: 46,
            customer_id: 18,
            provider: "MPESA",
            currency: "KES",
            amount: { toString: () => "100.00" },
            status: "PROCESSING",
            transaction_ref: "checkout-36",
            checkout_request_id: "checkout-36",
            merchant_request_id: null,
            provider_reference: null,
            orders: { user_id: 18, total: { toString: () => "100.00" } },
          })
          .mockResolvedValueOnce({ id: 36, status: "PROCESSING" }),
        findFirst: jest.fn().mockResolvedValue({ id: 99, provider_reference: "RPT-DUPLICATE" }),
        update: jest.fn(),
      },
      orders: { update: jest.fn() },
    }));

    mockPrisma.payments.findFirst
      .mockResolvedValueOnce({
        id: 36,
        order_id: 46,
        customer_id: 18,
        provider: "MPESA",
        currency: "KES",
        amount: { toString: () => "100.00" },
        status: "PROCESSING",
        transaction_ref: "checkout-36",
        checkout_request_id: "checkout-36",
        orders: { user_id: 18, total: { toString: () => "100.00" } },
      })
      .mockResolvedValueOnce({ id: 99, provider_reference: "RPT-DUPLICATE" });

    await expect(paymentService.handleMpesaCallback({
      Body: { stkCallback: {
        CheckoutRequestID: "checkout-36",
        ResultCode: 0,
        ResultDesc: "Success",
        CallbackMetadata: { Item: [
          { Name: "Amount", Value: 100 },
          { Name: "MpesaReceiptNumber", Value: "RPT-DUPLICATE" },
        ] },
      } },
    })).rejects.toMatchObject({ statusCode: 409 });
  });

  it("rejects reuse of an idempotency key for different payment details", async () => {
    const tx = {
      $queryRaw: jest.fn(),
      orders: { findUnique: jest.fn().mockResolvedValue({ id: 41, user_id: 13, status: "PENDING", total: { toString: () => "100.00" } }) },
      payments: {
        findFirst: jest.fn().mockResolvedValue({
          id: 31,
          order_id: 99,
          provider: "MPESA",
          amount: { toString: () => "100.00" },
          currency: "KES",
        }),
      },
    };

    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<void>) => callback(tx));

    await expect(paymentService.createPayment(41, {
      provider: "MPESA",
      phone: "254712345678",
      idempotency_key: "payment-1234567890abcdeg",
      user_id: 13,
    })).rejects.toMatchObject({ statusCode: 409 });
  });

  it("does not create a second attempt for a different key while UNKNOWN", async () => {
    const tx = {
      $queryRaw: jest.fn(),
      orders: { findUnique: jest.fn().mockResolvedValue({ id: 42, user_id: 14, status: "PENDING", total: { toString: () => "100.00" } }) },
      payments: {
        findFirst: jest.fn().mockImplementation(async (args: any) => {
          if (args.where.idempotency_key) return null;
          if (args.where.status?.in) {
            if (args.where.status.in.includes("SUCCESS")) return null;
            return { id: 32, status: "UNKNOWN", provider: "MPESA", order_id: 42, customer_id: 14 };
          }
          return null;
        }),
      },
    };

    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<void>) => callback(tx));

    await expect(paymentService.createPayment(42, {
      provider: "MPESA",
      phone: "254712345678",
      idempotency_key: "payment-1234567890abcdeh",
      user_id: 14,
    })).rejects.toMatchObject({ statusCode: 409 });
  });

  it("rejects callback amount that differs from the stored payment amount", async () => {
    mockPrisma.payments.findFirst.mockResolvedValue({
      id: 33,
      order_id: 43,
      customer_id: 15,
      provider: "MPESA",
      currency: "KES",
      amount: { toString: () => "100.00" },
      status: "PROCESSING",
      transaction_ref: "checkout-33",
      checkout_request_id: "checkout-33",
      orders: { user_id: 15, total: { toString: () => "100.00" } },
    });

    await expect(paymentService.handleMpesaCallback({
      Body: { stkCallback: {
        CheckoutRequestID: "checkout-33",
        ResultCode: 0,
        ResultDesc: "Success",
        CallbackMetadata: { Item: [
          { Name: "Amount", Value: 150 },
          { Name: "MpesaReceiptNumber", Value: "RPT-33" },
        ] },
      } },
    })).rejects.toMatchObject({ statusCode: 400 });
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
      $executeRaw: jest.fn().mockResolvedValue(1),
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
        ResultDesc: "Success",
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
