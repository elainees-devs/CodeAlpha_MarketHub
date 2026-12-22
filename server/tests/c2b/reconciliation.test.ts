jest.mock("../../src/utils", () => {
  const mockPrisma: any = {
    c2bTransaction: {
      findMany: jest.fn(),
      count: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    payments: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    orders: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    c2bReconciliationAttempt: {
      create: jest.fn(),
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

describe("C2B reconciliation", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("lists C2B transactions with pagination and status filter", async () => {
    mockPrisma.c2bTransaction.findMany.mockResolvedValue([{ id: 1, transaction_id: "TX-1" }]);
    mockPrisma.c2bTransaction.count.mockResolvedValue(1);

    await expect(paymentService.listC2bTransactions({ status: "UNKNOWN_REFERENCE", page: 1, limit: 20 })).resolves.toEqual({
      data: [{ id: 1, transaction_id: "TX-1" }],
      meta: { total: 1, page: 1, limit: 20, totalPages: 1 },
    });
  });

  it("rejects manual reconciliation without evidence or reason", async () => {
    await expect(paymentService.manuallyAllocateC2bTransaction({
      transactionId: "TX-1",
      orderId: 41,
      amount: 1250,
      evidence: "",
      reason: "",
      changedBy: 7,
    })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("rejects a transaction ID that is already allocated", async () => {
    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<void>) => {
      const tx = {
        c2bTransaction: {
          findFirst: jest.fn().mockResolvedValue({
            id: 1,
            transaction_id: "TX-1",
            transaction_amount: { toString: () => "1250.00" },
            bill_reference: "MH000041A1B2C3D4",
          }),
        },
        $queryRaw: jest.fn().mockResolvedValue([]),
        payments: { findFirst: jest.fn().mockResolvedValue({ id: 12 }) },
        orders: {
          findUnique: jest.fn().mockResolvedValue({ id: 41, total: { toString: () => "1250.00" }, user_id: 7 }),
          update: jest.fn(),
        },
        c2bReconciliationAttempt: { create: jest.fn() },
      };
      await callback(tx);
    });

    await expect(paymentService.manuallyAllocateC2bTransaction({
      transactionId: "TX-1",
      orderId: 41,
      amount: 1250,
      evidence: "Provider settlement screenshot",
      reason: "Verified settlement record",
      changedBy: 7,
    })).rejects.toMatchObject({ statusCode: 409 });
  });

  it("rejects reconciliation when amount does not match the order", async () => {
    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<void>) => {
      const tx = {
        c2bTransaction: {
          findFirst: jest.fn().mockResolvedValue({
            id: 1,
            transaction_id: "TX-1",
            transaction_amount: { toString: () => "1250.00" },
            bill_reference: "MH000041A1B2C3D4",
          }),
        },
        $queryRaw: jest.fn().mockResolvedValue([]),
        payments: { findFirst: jest.fn().mockResolvedValue(null) },
        orders: {
          findUnique: jest.fn().mockResolvedValue({ id: 41, total: { toString: () => "1250.00" }, user_id: 7 }),
          update: jest.fn(),
        },
        c2bReconciliationAttempt: { create: jest.fn() },
      };
      await callback(tx);
    });

    await expect(paymentService.manuallyAllocateC2bTransaction({
      transactionId: "TX-1",
      orderId: 41,
      amount: 100,
      evidence: "Provider settlement ID TX-1",
      reason: "Amount review",
      changedBy: 7,
    })).rejects.toMatchObject({ statusCode: 400 });
  });
});
