export {};

jest.mock("axios", () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
  },
}));

jest.mock("../../src/utils", () => {
  const mockPrisma = {
    payments: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
    $queryRaw: jest.fn(),
    $executeRaw: jest.fn(),
    $transaction: jest.fn(),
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
      "PENDING", "PROCESSING", "UNKNOWN", "SUCCESS", "COMPLETED", "FAILED", "REFUNDED", "CANCELLED",
    ],
    PAYMENT_PROVIDERS: ["MPESA", "MPESA_C2B", "STRIPE", "PAYPAL", "COD"],
    SHIPMENT_STATUS: ["PENDING", "SHIPPED", "DELIVERED", "CANCELLED"],
  };
});

jest.mock("../../src/services/auditLog.service", () => ({
  auditLogService: { createAuditLog: jest.fn() },
}));

const { prisma: prismaClient } = require("../../src/utils");
const { paymentService } = require("../../src/services/payment.service");

const mockPrisma = prismaClient;

const actorSelf = { id: 7, roles: ["CUSTOMER"] };
const actorOther = { id: 8, roles: ["CUSTOMER"] };
const actorAdmin = { id: 1, roles: ["ADMIN"] };

const makePaymentEntity = () => ({
  id: 101,
  order_id: 501,
  customer_id: 7,
  provider: "MPESA",
  amount: { toNumber: () => 1200 },
  status: "SUCCESS",
  transaction_ref: "TX-101",
  attempt_count: 1,
  created_at: new Date("2026-12-22T00:00:00.000Z"),
});

describe("Payment ownership authorization", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns 403 for non-privileged users requesting another user's payment by id", async () => {
    mockPrisma.payments.findFirst.mockResolvedValue(null);

    await expect(paymentService.getPaymentById(101, actorOther)).rejects.toMatchObject({ statusCode: 403 });
    expect(mockPrisma.payments.findFirst).toHaveBeenCalledWith({
      where: {
        id: 101,
        orders: { user_id: 8 },
      },
    });
    expect(mockPrisma.payments.findUnique).not.toHaveBeenCalled();
  });

  it("returns 404 for admin when payment is missing", async () => {
    mockPrisma.payments.findUnique.mockResolvedValue(null);

    await expect(paymentService.getPaymentById(404, actorAdmin)).rejects.toMatchObject({ statusCode: 404 });
    expect(mockPrisma.payments.findUnique).toHaveBeenCalledWith({ where: { id: 404 } });
  });

  it("returns payments for self with pagination metadata", async () => {
    mockPrisma.payments.findMany.mockResolvedValue([makePaymentEntity()]);
    mockPrisma.payments.count.mockResolvedValue(1);

    const result = await paymentService.getUserPayments(7, actorSelf, 1, 10);

    expect(result.data).toHaveLength(1);
    expect(result.meta).toEqual({ total: 1, page: 1, limit: 10, totalPages: 1 });
    expect(mockPrisma.payments.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { orders: { user_id: 7 } },
    }));
  });

  it("blocks non-privileged users from reading other users payment lists", async () => {
    await expect(paymentService.getUserPayments(7, actorOther, 1, 10)).rejects.toMatchObject({ statusCode: 403 });
    expect(mockPrisma.payments.findMany).not.toHaveBeenCalled();
    expect(mockPrisma.payments.count).not.toHaveBeenCalled();
  });
});
