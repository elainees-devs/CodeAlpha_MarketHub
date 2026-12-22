jest.mock("../../src/utils", () => {
  const mockPrisma: any = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    $executeRaw: jest.fn().mockResolvedValue(1),
    $transaction: jest.fn(),
    c2bTransaction: {
      upsert: jest.fn().mockResolvedValue({ id: 1 }),
      create: jest.fn().mockResolvedValue({ id: 1 }),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
    },
    c2bTransactions: {
      upsert: jest.fn().mockResolvedValue({ id: 1 }),
    },
    payments: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    orders: {
      update: jest.fn(),
    },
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
  auditLogService: { createAuditLog: jest.fn() },
}));

jest.mock("axios");

import { prisma } from "../../src/utils";
import { paymentService } from "../../src/services/payment.service";

const mockPrisma = prisma as any;

const validPayload = {
  TransactionType: "Pay Bill",
  TransID: "TEST123456",
  TransTime: "20261221143005",
  TransAmount: 1250,
  BusinessShortCode: "174379",
  BillRefNumber: "MH000041A1B2C3D4",
  InvoiceNumber: "",
  OrgAccountBalance: "5000",
  ThirdPartyTransID: "",
  MSISDN: "254700000000",
  FirstName: "Test",
  MiddleName: "",
  LastName: "Customer",
};

describe("C2B callback endpoints", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.MPESA_SHORTCODE = "174379";
    process.env.MPESA_C2B_EXTERNAL_VALIDATION_ENABLED = "true";
    mockPrisma.$queryRaw.mockResolvedValue([]);
  });

  it("accepts a structurally valid C2B validation callback", async () => {
    mockPrisma.payments.findFirst.mockResolvedValue({
      id: 12,
      order_id: 41,
      provider: "MPESA_C2B",
      status: "PROCESSING",
      c2b_payment_reference: "MH000041A1B2C3D4",
      amount: { toString: () => "1250.00" },
      orders: { id: 41, total: { toString: () => "1250.00" } },
    });

    await expect(paymentService.handleC2bValidation(validPayload)).resolves.toEqual({
      ResultCode: 0,
      ResultDesc: "Accepted",
    });
    expect(mockPrisma.c2bTransactions.upsert).not.toHaveBeenCalled();
    expect(mockPrisma.payments.update).not.toHaveBeenCalled();
    expect(mockPrisma.orders.update).not.toHaveBeenCalled();
  });

  it("rejects validation when external C2B validation is disabled", async () => {
    process.env.MPESA_C2B_EXTERNAL_VALIDATION_ENABLED = "false";

    await expect(paymentService.handleC2bValidation(validPayload)).resolves.toEqual({
      ResultCode: 1,
      ResultDesc: "Rejected - external C2B validation is not enabled",
    });
    expect(mockPrisma.c2bTransactions.upsert).not.toHaveBeenCalled();
    expect(mockPrisma.payments.update).not.toHaveBeenCalled();
    expect(mockPrisma.orders.update).not.toHaveBeenCalled();
  });

  it("rejects malformed C2B validation payloads without writes", async () => {
    await expect(paymentService.handleC2bValidation({ TransID: "missing-fields" })).resolves.toEqual({
      ResultCode: 1,
      ResultDesc: "Rejected - invalid C2B payload",
    });
    expect(mockPrisma.c2bTransactions.upsert).not.toHaveBeenCalled();
    expect(mockPrisma.payments.update).not.toHaveBeenCalled();
    expect(mockPrisma.orders.update).not.toHaveBeenCalled();
  });

  it("rejects validation callbacks with an invalid timestamp without writes", async () => {
    await expect(paymentService.handleC2bValidation({
      ...validPayload,
      TransTime: "20260230000000",
    })).resolves.toEqual({
      ResultCode: 1,
      ResultDesc: "Rejected - invalid transaction timestamp",
    });
    expect(mockPrisma.c2bTransactions.upsert).not.toHaveBeenCalled();
    expect(mockPrisma.payments.update).not.toHaveBeenCalled();
    expect(mockPrisma.orders.update).not.toHaveBeenCalled();
  });

  it("rejects validation callbacks with an invalid BillRef format without writes", async () => {
    await expect(paymentService.handleC2bValidation({
      ...validPayload,
      BillRefNumber: "ORDER-41",
    })).resolves.toEqual({
      ResultCode: 1,
      ResultDesc: "Rejected - invalid bill reference format",
    });
    expect(mockPrisma.c2bTransactions.upsert).not.toHaveBeenCalled();
    expect(mockPrisma.payments.update).not.toHaveBeenCalled();
    expect(mockPrisma.orders.update).not.toHaveBeenCalled();
  });

  it("rejects validation callbacks with an invalid shortcode", async () => {
    await expect(paymentService.handleC2bValidation({
      ...validPayload,
      BusinessShortCode: "999999",
    })).resolves.toEqual({
      ResultCode: 1,
      ResultDesc: "Rejected - invalid merchant shortcode",
    });
    expect(mockPrisma.c2bTransactions.upsert).not.toHaveBeenCalled();
    expect(mockPrisma.payments.update).not.toHaveBeenCalled();
    expect(mockPrisma.orders.update).not.toHaveBeenCalled();
  });

  it("rejects validation for an unknown account reference without writes", async () => {
    mockPrisma.payments.findFirst.mockResolvedValue(null);

    await expect(paymentService.handleC2bValidation(validPayload)).resolves.toEqual({
      ResultCode: 1,
      ResultDesc: "Rejected - unknown or ineligible bill reference",
    });
    expect(mockPrisma.c2bTransactions.upsert).not.toHaveBeenCalled();
    expect(mockPrisma.payments.update).not.toHaveBeenCalled();
    expect(mockPrisma.orders.update).not.toHaveBeenCalled();
  });

  it("rejects validation for an amount mismatch without writes", async () => {
    mockPrisma.payments.findFirst.mockResolvedValue({
      id: 12,
      order_id: 41,
      provider: "MPESA_C2B",
      status: "PROCESSING",
      c2b_payment_reference: "MH000041A1B2C3D4",
      amount: { toString: () => "1250.00" },
      orders: { id: 41, total: { toString: () => "1250.00" } },
    });

    await expect(paymentService.handleC2bValidation({
      ...validPayload,
      TransAmount: 500,
    })).resolves.toEqual({
      ResultCode: 1,
      ResultDesc: "Rejected - amount mismatch",
    });
    expect(mockPrisma.c2bTransactions.upsert).not.toHaveBeenCalled();
    expect(mockPrisma.payments.update).not.toHaveBeenCalled();
    expect(mockPrisma.orders.update).not.toHaveBeenCalled();
  });

  it("atomically confirms an exact C2B payment", async () => {
    const payment = {
      id: 12,
      order_id: 41,
      customer_id: 7,
      provider: "MPESA_C2B",
      c2b_payment_reference: "MH000041A1B2C3D4",
      amount: { toString: () => "1250.00" },
      currency: "KES",
      status: "PROCESSING",
      provider_reference: null,
      merchant_request_id: null,
      transaction_ref: "pending-ref",
      orders: {
        id: 41,
        user_id: 7,
        total: { toString: () => "1250.00" },
      },
    };

    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<void>) => {
      const tx = {
        $queryRaw: jest.fn().mockResolvedValue([]),
        $executeRaw: jest.fn().mockResolvedValue(1),
        payments: {
          findFirst: jest.fn()
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce(payment)
            .mockResolvedValueOnce(null),
          findUnique: jest.fn().mockResolvedValue({ ...payment, status: "PROCESSING" }),
          update: jest.fn().mockResolvedValue({ ...payment, status: "SUCCESS" }),
        },
        c2bTransaction: {
          upsert: jest.fn().mockResolvedValue({ id: 1 }),
          create: jest.fn().mockResolvedValue({ id: 1 }),
        },
        orders: {
          update: jest.fn().mockResolvedValue({ id: 41, status: "CONFIRMED" }),
        },
      };
      await callback(tx);
    });

    await expect(paymentService.handleC2bConfirmation(validPayload, JSON.stringify(validPayload))).resolves.toEqual({
      ResultCode: 0,
      ResultDesc: "C2B Payment Accepted",
    });
  });

  it("rejects a duplicate TransID with conflicting allocation", async () => {
    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<void>) => {
      const tx = {
        c2bTransaction: {
          upsert: jest.fn().mockResolvedValue({ id: 1 }),
          create: jest.fn().mockResolvedValue({ id: 1 }),
        },
        $queryRaw: jest.fn().mockResolvedValue([]),
        $executeRaw: jest.fn().mockResolvedValue(1),
        payments: {
          findFirst: jest.fn().mockResolvedValue({
            id: 12,
            order_id: 41,
            c2b_payment_reference: "MH000041A1B2C3D4",
            amount: { toString: () => "100.00" },
            status: "SUCCESS",
          }),
          findUnique: jest.fn(),
          update: jest.fn(),
        },
        orders: { update: jest.fn() },
      };
      await callback(tx);
    });

    await expect(paymentService.handleC2bConfirmation(validPayload, JSON.stringify(validPayload))).resolves.toEqual({
      ResultCode: 1,
      ResultDesc: "C2B payment rejected and quarantined",
    });
  });

  it("quarantines an unknown bill reference", async () => {
    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<void>) => {
      const tx = {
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
      };
      await callback(tx);
    });

    await expect(paymentService.handleC2bConfirmation(validPayload, JSON.stringify(validPayload))).resolves.toEqual({
      ResultCode: 1,
      ResultDesc: "C2B payment rejected and quarantined",
    });
  });
});
