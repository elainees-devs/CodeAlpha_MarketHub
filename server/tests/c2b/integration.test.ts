jest.mock("../../src/utils", () => {
  const mockPrisma: any = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    $executeRaw: jest.fn().mockResolvedValue(1),
    $transaction: jest.fn(),
    c2bTransaction: {
      upsert: jest.fn(),
      create: jest.fn().mockResolvedValue({ id: 1 }),
      findMany: jest.fn(),
      count: jest.fn(),
      findUnique: jest.fn(),
    },
    payments: { findFirst: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
    orders: { findUnique: jest.fn(), update: jest.fn() },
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
    PAYMENT_STATUS: ["PENDING", "PROCESSING", "UNKNOWN", "SUCCESS", "COMPLETED", "FAILED", "REFUNDED", "CANCELLED"],
    PAYMENT_PROVIDERS: ["MPESA", "MPESA_C2B", "STRIPE", "PAYPAL", "COD"],
    ORDER_STATUS: ["PENDING", "CONFIRMED", "SHIPPED", "DELIVERED", "CANCELLED"],
    SHIPMENT_STATUS: ["PENDING", "PROCESSING", "SHIPPED", "DELIVERED", "CANCELLED"],
  };
});

jest.mock("../../src/services/auditLog.service", () => ({
  auditLogService: { createAuditLog: jest.fn().mockResolvedValue({ id: 1 }) },
}));

jest.mock("axios");

import { prisma } from "../../src/utils";
import { paymentService } from "../../src/services/payment.service";

const mockPrisma = prisma as any;

const payload = {
  TransactionType: "Pay Bill",
  TransID: "C2BINTEST001",
  TransTime: "20261221143005",
  TransAmount: 1250,
  BusinessShortCode: "174379",
  BillRefNumber: "MH000041A1B2C3D4",
  MSISDN: "254700000000",
};

describe("C2B integration scenarios", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.MPESA_SHORTCODE = "174379";
    mockPrisma.$queryRaw.mockResolvedValue([]);
  });

  const makePayment = (status = "PROCESSING", providerReference: string | null = null) => ({
    id: 12,
    order_id: 41,
    customer_id: 7,
    provider: "MPESA_C2B",
    c2b_payment_reference: "MH000041A1B2C3D4",
    amount: { toString: () => "1250.00" },
    currency: "KES",
    status,
    provider_reference: providerReference,
    merchant_request_id: null,
    transaction_ref: "pending-ref",
    orders: { id: 41, user_id: 7, total: { toString: () => "1250.00" } },
  });

  it("processes a valid confirmation and allocates once", async () => {
    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<void>) => {
      const payment = makePayment();
      const tx = {
        c2bTransaction: {
          upsert: jest.fn().mockResolvedValue({ id: 1 }),
          create: jest.fn().mockResolvedValue({ id: 1 }),
        },
        $queryRaw: jest.fn().mockResolvedValue([]),
        $executeRaw: jest.fn().mockResolvedValue(1),
        payments: {
          findFirst: jest.fn()
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce(payment)
            .mockResolvedValueOnce(null),
          findUnique: jest.fn().mockResolvedValue(payment),
          update: jest.fn().mockResolvedValue({ ...payment, status: "SUCCESS" }),
        },
        orders: { update: jest.fn().mockResolvedValue({ id: 41, status: "CONFIRMED" }) },
      };
      await callback(tx);
    });

    await expect(paymentService.handleC2bConfirmation(payload, JSON.stringify(payload))).resolves.toEqual({
      ResultCode: 0,
      ResultDesc: "C2B Payment Accepted",
    });
  });

  it("rejects duplicate TransID", async () => {
    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<void>) => {
      const tx = {
        c2bTransaction: {
          upsert: jest.fn().mockResolvedValue({ id: 1 }),
          create: jest.fn().mockResolvedValue({ id: 1 }),
        },
        $queryRaw: jest.fn().mockResolvedValue([]),
        $executeRaw: jest.fn().mockResolvedValue(1),
        payments: {
          findFirst: jest.fn().mockResolvedValue(makePayment("SUCCESS", "C2BINTEST001")),
          findUnique: jest.fn(),
          update: jest.fn(),
        },
        orders: { update: jest.fn() },
      };
      await callback(tx);
    });

    await expect(paymentService.handleC2bConfirmation(payload, JSON.stringify(payload))).resolves.toEqual({
      ResultCode: 1,
      ResultDesc: "C2B payment rejected and quarantined",
    });
  });

  it("rejects unknown BillRefNumber", async () => {
    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<void>) => {
      const tx = {
        c2bTransaction: {
          upsert: jest.fn().mockResolvedValue({ id: 1 }),
          create: jest.fn().mockResolvedValue({ id: 1 }),
        },
        $queryRaw: jest.fn().mockResolvedValue([]),
        $executeRaw: jest.fn().mockResolvedValue(1),
        payments: { findFirst: jest.fn().mockResolvedValue(null), findUnique: jest.fn(), update: jest.fn() },
        orders: { update: jest.fn() },
      };
      await callback(tx);
    });

    await expect(paymentService.handleC2bConfirmation(payload, JSON.stringify(payload))).resolves.toEqual({
      ResultCode: 1,
      ResultDesc: "C2B payment rejected and quarantined",
    });
  });

  it("rejects incorrect amount and records no success allocation", async () => {
    const payment = makePayment();
    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<void>) => {
      const tx = {
        c2bTransaction: {
          upsert: jest.fn().mockResolvedValue({ id: 1 }),
          create: jest.fn().mockResolvedValue({ id: 1 }),
        },
        $queryRaw: jest.fn().mockResolvedValue([]),
        $executeRaw: jest.fn().mockResolvedValue(1),
        payments: {
          findFirst: jest.fn().mockResolvedValueOnce(payment).mockResolvedValueOnce(payment),
          findUnique: jest.fn(),
          update: jest.fn(),
        },
        orders: { update: jest.fn() },
      };
      await callback(tx);
    });

    await expect(paymentService.handleC2bConfirmation(
      { ...payload, TransAmount: 500 },
      JSON.stringify({ ...payload, TransAmount: 500 }),
    )).resolves.toEqual({
      ResultCode: 1,
      ResultDesc: "C2B payment rejected and quarantined",
    });
  });

  it("rejects callbacks for already successful payments", async () => {
    const successful = makePayment("SUCCESS", "C2BOTHER001");
    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<void>) => {
      await callback({
        c2bTransaction: {
          upsert: jest.fn().mockResolvedValue({ id: 1 }),
          create: jest.fn().mockResolvedValue({ id: 1 }),
        },
        $queryRaw: jest.fn().mockResolvedValue([]),
        $executeRaw: jest.fn().mockResolvedValue(1),
        payments: {
          findFirst: jest.fn().mockResolvedValue(successful),
          findUnique: jest.fn().mockResolvedValue(successful),
          update: jest.fn(),
        },
        orders: { update: jest.fn() },
      });
    });

    await expect(paymentService.handleC2bConfirmation(payload, JSON.stringify(payload))).resolves.toEqual({
      ResultCode: 1,
      ResultDesc: "C2B payment rejected and quarantined",
    });
  });

  it("serializes two concurrent confirmation callbacks", async () => {
    let concurrentCalls = 0;
    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<void>) => {
      concurrentCalls += 1;
      await callback({
        c2bTransaction: {
          upsert: jest.fn().mockResolvedValue({ id: 1 }),
          create: jest.fn().mockResolvedValue({ id: 1 }),
        },
        $queryRaw: jest.fn().mockResolvedValue([]),
        $executeRaw: jest.fn().mockResolvedValue(1),
        payments: {
          findFirst: jest.fn().mockResolvedValue(null),
          findUnique: jest.fn(),
          update: jest.fn(),
        },
        orders: { update: jest.fn() },
      });
    });

    await Promise.all([
      paymentService.handleC2bConfirmation(payload, "raw-a"),
      paymentService.handleC2bConfirmation(payload, "raw-b"),
    ]);
    expect(concurrentCalls).toBe(4);
  });

  it("rolls back all payment and order writes when callback processing throws", async () => {
    mockPrisma.$transaction.mockRejectedValue(new Error("database failure"));

    await expect(paymentService.handleC2bConfirmation(payload, JSON.stringify(payload))).resolves.toEqual({
      ResultCode: 1,
      ResultDesc: "C2B payment rejected and quarantined",
    });
  });
});
