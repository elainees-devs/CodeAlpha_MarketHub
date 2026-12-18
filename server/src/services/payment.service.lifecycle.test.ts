import axios from "axios";
import { paymentService } from "./payment.service";
import { prisma } from "../utils";

jest.mock("axios");

jest.mock("../utils", () => {
  const actual = jest.requireActual("../utils");

  return {
    ...actual,
    prisma: {
      $transaction: jest.fn(),
      payments: {
        update: jest.fn(),
        findUnique: jest.fn(),
        findFirst: jest.fn(),
      },
      orders: {
        findUnique: jest.fn(),
      },
    },
  };
});

jest.mock("./auditLog.service", () => ({
  auditLogService: {
    createAuditLog: jest.fn(),
  },
}));

const mockedAxios = axios as jest.Mocked<typeof axios>;

const decimalAmount = {
  toString: () => "2250",
  toNumber: () => 2250,
};

describe("PaymentService lifecycle protections", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.MPESA_CONSUMER_KEY = "consumer-key";
    process.env.MPESA_CONSUMER_SECRET = "consumer-secret";
    process.env.MPESA_SHORTCODE = "174379";
    process.env.MPESA_PASSKEY = "passkey";
    process.env.MPESA_CALLBACK_URL = "https://example.com/callback";
    process.env.MPESA_ENVIRONMENT = "sandbox";
  });

  it("returns the existing unresolved payment for duplicate-click payment initiation", async () => {
    const unresolvedPayment = {
      id: 15,
      order_id: 41,
      customer_id: 7,
      provider: "MPESA",
      amount: decimalAmount,
      status: "PROCESSING",
      transaction_ref: "checkout-ref",
      attempt_count: 1,
      created_at: new Date(),
    };

    const tx = {
      $queryRaw: jest.fn(),
      orders: {
        findUnique: jest.fn().mockResolvedValue({
          id: 41,
          user_id: 7,
          status: "PENDING",
          total: decimalAmount,
        }),
      },
      payments: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(unresolvedPayment),
        create: jest.fn(),
      },
    };

    (prisma.$transaction as jest.Mock).mockImplementation((callback) => callback(tx));

    const result = await paymentService.createPayment(
      41,
      { provider: "MPESA", phone: "0712345678", user_id: 7 },
      7,
    );

    expect(tx.$queryRaw).toHaveBeenCalled();
    expect(tx.payments.create).not.toHaveBeenCalled();
    expect(result.id).toBe(15);
    expect(result.attempt_count).toBe(1);
  });

  it("rejects providers that are not configured for live payments", async () => {
    await expect(
      paymentService.createPayment(
        41,
        { provider: "COD", user_id: 7 },
        7,
      ),
    ).rejects.toThrow("COD is not configured for live payments");

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("fails fast when required M-Pesa credentials are missing", async () => {
    delete process.env.MPESA_PASSKEY;

    await expect(
      paymentService.createPayment(
        41,
        { provider: "MPESA", phone: "0712345678", user_id: 7 },
        7,
      ),
    ).rejects.toThrow("M-Pesa is not configured. Missing: MPESA_PASSKEY");

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("returns an existing payment when payment idempotency key is reused", async () => {
    const existingByKey = {
      id: 16,
      order_id: 41,
      customer_id: 7,
      provider: "MPESA",
      amount: decimalAmount,
      status: "PENDING",
      transaction_ref: "idempotent-ref",
      attempt_count: 1,
      created_at: new Date(),
    };

    const tx = {
      $queryRaw: jest.fn(),
      orders: {
        findUnique: jest.fn().mockResolvedValue({
          id: 41,
          user_id: 7,
          status: "PENDING",
          total: decimalAmount,
        }),
      },
      payments: {
        findFirst: jest.fn().mockResolvedValue(existingByKey),
        create: jest.fn(),
      },
    };

    (prisma.$transaction as jest.Mock).mockImplementation((callback) => callback(tx));

    const result = await paymentService.createPayment(
      41,
      {
        provider: "MPESA",
        phone: "0712345678",
        user_id: 7,
        idempotency_key: "payment-0123456789abcdef",
      },
      7,
    );

    expect(tx.payments.create).not.toHaveBeenCalled();
    expect(result.id).toBe(16);
    expect(result.transaction_ref).toBe("idempotent-ref");
  });

  it("creates a new retry attempt after a failed M-Pesa attempt", async () => {
    const createdPayment = {
      id: 33,
      order_id: 41,
      customer_id: 7,
      provider: "MPESA",
      amount: decimalAmount,
      status: "PENDING",
      transaction_ref: "generated-uuid",
      attempt_count: 2,
      created_at: new Date(),
    };

    const tx = {
      $queryRaw: jest.fn(),
      orders: {
        findUnique: jest.fn().mockResolvedValue({
          id: 41,
          user_id: 7,
          status: "PENDING",
          total: decimalAmount,
        }),
      },
      payments: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ attempt_count: 1 }),
        create: jest.fn().mockResolvedValue(createdPayment),
      },
    };

    (prisma.$transaction as jest.Mock).mockImplementation((callback) => callback(tx));
    mockedAxios.get.mockResolvedValue({ data: { access_token: "token" } } as any);
    mockedAxios.post.mockResolvedValue({
      data: {
        CheckoutRequestID: "checkout-request-id",
        MerchantRequestID: "merchant-request-id",
      },
    } as any);

    await paymentService.createPayment(
      41,
      { provider: "MPESA", phone: "0712345678", user_id: 7 },
      7,
    );

    expect(tx.payments.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        order_id: 41,
        customer_id: 7,
        attempt_count: 2,
        provider: "MPESA",
      }),
    });
    expect(prisma.payments.update).toHaveBeenCalledWith({
      where: { id: 33 },
      data: expect.objectContaining({
        status: "PROCESSING",
        checkout_request_id: "checkout-request-id",
      }),
    });
  });

  it("marks an attempt as failed when phone validation fails", async () => {
    const createdPayment = {
      id: 44,
      order_id: 41,
      customer_id: 7,
      provider: "MPESA",
      amount: decimalAmount,
      status: "PENDING",
      transaction_ref: "generated-uuid",
      attempt_count: 1,
      created_at: new Date(),
    };

    const tx = {
      $queryRaw: jest.fn(),
      orders: {
        findUnique: jest.fn().mockResolvedValue({
          id: 41,
          user_id: 7,
          status: "PENDING",
          total: decimalAmount,
        }),
      },
      payments: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(null),
        create: jest.fn().mockResolvedValue(createdPayment),
      },
    };

    (prisma.$transaction as jest.Mock).mockImplementation((callback) => callback(tx));

    await expect(
      paymentService.createPayment(
        41,
        { provider: "MPESA", phone: "abc", user_id: 7 },
        7,
      ),
    ).rejects.toThrow("Enter a valid Kenyan M-Pesa phone number");

    expect(prisma.payments.update).toHaveBeenCalledWith({
      where: { id: 44 },
      data: { status: "FAILED", failure_reason: "Enter a valid Kenyan M-Pesa phone number" },
    });
  });

  it("marks an attempt as UNKNOWN when M-Pesa is temporarily unavailable", async () => {
    const createdPayment = {
      id: 45,
      order_id: 41,
      customer_id: 7,
      provider: "MPESA",
      amount: decimalAmount,
      status: "PENDING",
      transaction_ref: "generated-uuid",
      attempt_count: 1,
      created_at: new Date(),
    };

    const tx = {
      $queryRaw: jest.fn(),
      orders: {
        findUnique: jest.fn().mockResolvedValue({
          id: 41,
          user_id: 7,
          status: "PENDING",
          total: decimalAmount,
        }),
      },
      payments: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(null),
        create: jest.fn().mockResolvedValue(createdPayment),
      },
    };

    (prisma.$transaction as jest.Mock).mockImplementation((callback) => callback(tx));
    mockedAxios.get.mockRejectedValue(new Error("network unreachable"));

    await expect(
      paymentService.createPayment(
        41,
        { provider: "MPESA", phone: "0712345678", user_id: 7 },
        7,
      ),
    ).rejects.toThrow("M-Pesa STK Push initiation failed");

    expect(prisma.payments.update).toHaveBeenCalledWith({
      where: { id: 45 },
      data: { status: "UNKNOWN", failure_reason: "M-Pesa response was unavailable" },
    });
  });

  it("rejects payment creation when the order is already paid", async () => {
    const tx = {
      $queryRaw: jest.fn(),
      orders: {
        findUnique: jest.fn().mockResolvedValue({
          id: 41,
          user_id: 7,
          status: "PENDING",
          total: decimalAmount,
        }),
      },
      payments: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce({
            id: 99,
            status: "SUCCESS",
          }),
        create: jest.fn(),
      },
    };

    (prisma.$transaction as jest.Mock).mockImplementation((callback) => callback(tx));

    await expect(
      paymentService.createPayment(
        41,
        { provider: "MPESA", phone: "0712345678", user_id: 7 },
        7,
      ),
    ).rejects.toThrow("This order has already been paid");

    expect(tx.payments.create).not.toHaveBeenCalled();
  });

  it("serializes creation attempts with an order-level advisory lock", async () => {
    const unresolvedPayment = {
      id: 67,
      order_id: 41,
      customer_id: 7,
      provider: "MPESA",
      amount: decimalAmount,
      status: "PROCESSING",
      transaction_ref: "checkout-ref",
      attempt_count: 1,
      created_at: new Date(),
    };

    const tx = {
      $queryRaw: jest.fn(),
      orders: {
        findUnique: jest.fn().mockResolvedValue({
          id: 41,
          user_id: 7,
          status: "PENDING",
          total: decimalAmount,
        }),
      },
      payments: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(unresolvedPayment),
        create: jest.fn(),
      },
    };

    (prisma.$transaction as jest.Mock).mockImplementation((callback) => callback(tx));

    await paymentService.createPayment(
      41,
      { provider: "MPESA", phone: "0712345678", user_id: 7 },
      7,
    );

    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it("rejects manual status checks when the order does not belong to the current user", async () => {
    (prisma.orders.findUnique as jest.Mock).mockResolvedValue({
      id: 41,
      user_id: 99,
      status: "PENDING",
      total: decimalAmount,
    });

    await expect(paymentService.getPaymentStatusForOrder(41, 7)).rejects.toThrow(
      "Forbidden: order does not belong to this user",
    );

    expect(prisma.payments.findFirst).not.toHaveBeenCalled();
  });

  it("reconciles an unresolved M-Pesa payment to SUCCESS on manual status check", async () => {
    (prisma.orders.findUnique as jest.Mock).mockResolvedValue({
      id: 41,
      user_id: 7,
      status: "PENDING",
      total: decimalAmount,
    });

    (prisma.payments.findFirst as jest.Mock).mockResolvedValue({
      id: 55,
      order_id: 41,
      provider: "MPESA",
      status: "PROCESSING",
      checkout_request_id: "checkout-processing",
      transaction_ref: "checkout-processing",
      created_at: new Date(),
      amount: decimalAmount,
      attempt_count: 1,
    });

    mockedAxios.get.mockResolvedValue({ data: { access_token: "token" } } as any);
    mockedAxios.post.mockResolvedValue({ data: { ResultCode: 0, ResultDesc: "Success" } } as any);

    const tx = {
      payments: {
        findUnique: jest.fn().mockResolvedValue({ id: 55, status: "PROCESSING" }),
        update: jest.fn().mockResolvedValue({ id: 55, status: "SUCCESS" }),
      },
      orders: {
        update: jest.fn().mockResolvedValue({ id: 41, status: "CONFIRMED" }),
      },
    };

    (prisma.$transaction as jest.Mock).mockImplementation((callback) => callback(tx));
    (prisma.payments.findUnique as jest.Mock).mockResolvedValue({
      id: 55,
      order_id: 41,
      provider: "MPESA",
      status: "SUCCESS",
      transaction_ref: "checkout-processing",
      checkout_request_id: "checkout-processing",
      amount: decimalAmount,
      attempt_count: 1,
      created_at: new Date(),
    });

    const result = await paymentService.getPaymentStatusForOrder(41, 7);

    expect(result?.status).toBe("SUCCESS");
    expect(tx.payments.update).toHaveBeenCalledWith({
      where: { id: 55 },
      data: expect.objectContaining({ status: "SUCCESS", checkout_request_id: "checkout-processing" }),
    });
    expect(tx.orders.update).toHaveBeenCalledWith({
      where: { id: 41 },
      data: { status: "CONFIRMED" },
    });
  });

  it("marks unresolved payments as UNKNOWN when reconciliation cannot reach M-Pesa", async () => {
    (prisma.orders.findUnique as jest.Mock).mockResolvedValue({
      id: 41,
      user_id: 7,
      status: "PENDING",
      total: decimalAmount,
    });

    (prisma.payments.findFirst as jest.Mock).mockResolvedValue({
      id: 56,
      order_id: 41,
      provider: "MPESA",
      status: "UNKNOWN",
      checkout_request_id: "checkout-unknown",
      transaction_ref: "checkout-unknown",
      created_at: new Date(),
      amount: decimalAmount,
      attempt_count: 1,
    });

    mockedAxios.get.mockRejectedValue(new Error("network down"));
    (prisma.payments.findUnique as jest.Mock).mockResolvedValue({
      id: 56,
      order_id: 41,
      provider: "MPESA",
      status: "UNKNOWN",
      transaction_ref: "checkout-unknown",
      checkout_request_id: "checkout-unknown",
      amount: decimalAmount,
      attempt_count: 1,
      created_at: new Date(),
    });

    const result = await paymentService.getPaymentStatusForOrder(41, 7);

    expect(result?.status).toBe("UNKNOWN");
    expect(prisma.payments.update).toHaveBeenCalledWith({
      where: { id: 56 },
      data: { status: "UNKNOWN", failure_reason: "M-Pesa reconciliation unavailable" },
    });
  });
});
