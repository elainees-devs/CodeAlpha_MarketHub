import express, { NextFunction, Request, Response } from "express";
import { createHmac } from "crypto";
import request from "supertest";
import paymentRouter from "./payment.route";
import { paymentService } from "../services";

jest.mock("../middlewares", () => {
  const actual = jest.requireActual("../middlewares");

  return {
    ...actual,
    authenticateMiddleware: (req: Request, _res: Response, next: NextFunction) => {
      (req as any).user = { id: 7, roles: [{ name: "CUSTOMER" }] };
      next();
    },
    requirePermission: () =>
      (_req: Request, _res: Response, next: NextFunction) => next(),
  };
});

jest.mock("../services", () => ({
  paymentService: {
    getPaymentById: jest.fn(),
    getUserPayments: jest.fn(),
    createPayment: jest.fn(),
    updatePayment: jest.fn(),
    getPaymentStatusForOrder: jest.fn(),
    handleMpesaCallback: jest.fn(),
    markPaymentSuccess: jest.fn(),
    failPayment: jest.fn(),
    deletePayment: jest.fn(),
  },
}));

const mockedPaymentService = paymentService as jest.Mocked<typeof paymentService>;

const app = express();
app.use(express.json());
app.use("/payments", paymentRouter);
app.use((error: any, _req: Request, res: Response, _next: NextFunction) => {
  res.status(error.statusCode || 500).json({ success: false, message: error.message });
});

describe("payment routes", () => {
  beforeEach(() => jest.clearAllMocks());

  afterEach(() => {
    delete process.env.MPESA_CALLBACK_TOKEN;
    delete process.env.MPESA_CALLBACK_SECRET;
    delete process.env.MPESA_ENVIRONMENT;
  });

  it("creates an owned order payment without trusting a client amount", async () => {
    mockedPaymentService.createPayment.mockResolvedValue({
      id: 12,
      order_id: 41,
      provider: "MPESA",
      amount: 2250,
      status: "PENDING",
      transaction_ref: "pending-ref",
      attempt_count: 1,
      created_at: new Date(),
    });

    const response = await request(app)
      .post("/payments/order/41")
      .set("Idempotency-Key", "payment-0123456789")
      .send({ provider: "MPESA", phone: "0712345678", amount: 1 });

    expect(response.status).toBe(201);
    expect(mockedPaymentService.createPayment).toHaveBeenCalledWith(
      41,
      expect.objectContaining({ provider: "MPESA", phone: "0712345678", idempotency_key: "payment-0123456789", user_id: 7 }),
      7,
      undefined,
    );
  });

  it("rejects create payment requests with a short idempotency key", async () => {
    const response = await request(app)
      .post("/payments/order/41")
      .set("Idempotency-Key", "short-key")
      .send({ provider: "MPESA", phone: "0712345678" });

    expect(response.status).toBe(400);
    expect(mockedPaymentService.createPayment).not.toHaveBeenCalled();
  });

  it("returns the owned order payment status", async () => {
    mockedPaymentService.getPaymentStatusForOrder.mockResolvedValue(null);

    const response = await request(app).get("/payments/order/41/status");

    expect(response.status).toBe(200);
    expect(mockedPaymentService.getPaymentStatusForOrder).toHaveBeenCalledWith(41, 7);
  });

  it("returns a payment by id", async () => {
    mockedPaymentService.getPaymentById.mockResolvedValue({
      id: 12,
      order_id: 41,
      provider: "MPESA",
      amount: 2250,
      status: "PENDING",
      transaction_ref: "checkout-ref",
      attempt_count: 1,
      created_at: new Date(),
    } as any);

    const response = await request(app).get("/payments/12");

    expect(response.status).toBe(200);
    expect(mockedPaymentService.getPaymentById).toHaveBeenCalledWith(12);
  });

  it("returns paginated user payments", async () => {
    mockedPaymentService.getUserPayments.mockResolvedValue({
      data: [],
      meta: { total: 0, page: 2, limit: 5, totalPages: 0 },
    });

    const response = await request(app).get("/payments/user/7?page=2&limit=5");

    expect(response.status).toBe(200);
    expect(mockedPaymentService.getUserPayments).toHaveBeenCalledWith(7, 2, 5);
  });

  it("marks a payment as successful", async () => {
    mockedPaymentService.markPaymentSuccess.mockResolvedValue({
      id: 12,
      order_id: 41,
      provider: "MPESA",
      amount: 2250,
      status: "SUCCESS",
      transaction_ref: "checkout-ref",
      attempt_count: 1,
      created_at: new Date(),
    });

    const response = await request(app)
      .patch("/payments/12/success")
      .send({ transaction_ref: "checkout-ref" });

    expect(response.status).toBe(200);
    expect(mockedPaymentService.markPaymentSuccess).toHaveBeenCalledWith(12, "checkout-ref", 7);
  });

  it("updates mutable payment fields", async () => {
    mockedPaymentService.updatePayment.mockResolvedValue({
      id: 12,
      order_id: 41,
      provider: "MPESA",
      amount: 2250,
      status: "FAILED",
      transaction_ref: "checkout-ref",
      attempt_count: 2,
      created_at: new Date(),
    });

    const response = await request(app)
      .patch("/payments/12")
      .send({ status: "FAILED", attempt_count: 2 });

    expect(response.status).toBe(200);
    expect(mockedPaymentService.updatePayment).toHaveBeenCalledWith(
      12,
      { status: "FAILED", transaction_ref: undefined, attempt_count: 2 },
      7,
      undefined,
    );
  });

  it("rejects updates without mutable fields", async () => {
    const response = await request(app)
      .patch("/payments/12")
      .send({});

    expect(response.status).toBe(400);
    expect(mockedPaymentService.updatePayment).not.toHaveBeenCalled();
  });

  it("marks a payment as failed", async () => {
    mockedPaymentService.failPayment.mockResolvedValue({
      id: 12,
      order_id: 41,
      provider: "MPESA",
      amount: 2250,
      status: "FAILED",
      transaction_ref: "checkout-ref",
      attempt_count: 1,
      created_at: new Date(),
    });

    const response = await request(app).post("/payments/12/fail");

    expect(response.status).toBe(200);
    expect(mockedPaymentService.failPayment).toHaveBeenCalledWith(12, 7, undefined);
  });

  it("deletes a payment", async () => {
    mockedPaymentService.deletePayment.mockResolvedValue(undefined);

    const response = await request(app).delete("/payments/12");

    expect(response.status).toBe(200);
    expect(mockedPaymentService.deletePayment).toHaveBeenCalledWith(12, 7, undefined);
  });

  it("processes M-Pesa callbacks", async () => {
    mockedPaymentService.handleMpesaCallback.mockResolvedValue(undefined);

    const response = await request(app)
      .post("/payments/callback/mpesa")
      .send({ Body: { stkCallback: { CheckoutRequestID: "checkout-ref", ResultCode: 0 } } });

    expect(response.status).toBe(200);
  });

  it("rejects a callback when an optional callback token is configured but missing", async () => {
    process.env.MPESA_CALLBACK_TOKEN = "secret-token";

    const response = await request(app)
      .post("/payments/callback/mpesa")
      .send({ Body: { stkCallback: { CheckoutRequestID: "checkout-ref", ResultCode: 0 } } });

    expect(response.status).toBe(401);
  });

  it("rejects callback processing in production when callback authentication is not configured", async () => {
    process.env.MPESA_ENVIRONMENT = "production";

    const response = await request(app)
      .post("/payments/callback/mpesa")
      .send({ Body: { stkCallback: { CheckoutRequestID: "checkout-ref", ResultCode: 0 } } });

    expect(response.status).toBe(503);
    expect(mockedPaymentService.handleMpesaCallback).not.toHaveBeenCalled();
  });

  it("rejects callbacks with a wrong token when callback token auth is configured", async () => {
    process.env.MPESA_CALLBACK_TOKEN = "secret-token";

    const response = await request(app)
      .post("/payments/callback/mpesa")
      .set("x-mpesa-signature", "wrong-token")
      .send({ Body: { stkCallback: { CheckoutRequestID: "checkout-ref", ResultCode: 0 } } });

    expect(response.status).toBe(401);
    expect(mockedPaymentService.handleMpesaCallback).not.toHaveBeenCalled();
  });

  it("accepts a callback with a configured callback token", async () => {
    process.env.MPESA_CALLBACK_TOKEN = "secret-token";

    const response = await request(app)
      .post("/payments/callback/mpesa")
      .set("x-mpesa-signature", "secret-token")
      .send({ Body: { stkCallback: { CheckoutRequestID: "checkout-ref", ResultCode: 0 } } });

    expect(response.status).toBe(200);
    expect(mockedPaymentService.handleMpesaCallback).toHaveBeenCalledTimes(1);
  });

  it("accepts a callback signed with MPESA_CALLBACK_SECRET", async () => {
    process.env.MPESA_CALLBACK_SECRET = "mpesa-signing-secret";
    const body = { Body: { stkCallback: { CheckoutRequestID: "checkout-ref", ResultCode: 0 } } };
    const signature = createHmac("sha256", process.env.MPESA_CALLBACK_SECRET)
      .update(JSON.stringify(body))
      .digest("hex");

    const response = await request(app)
      .post("/payments/callback/mpesa")
      .set("x-mpesa-signature", signature)
      .send(body);

    expect(response.status).toBe(200);
  });

  it("accepts callback signatures with the sha256= prefix", async () => {
    process.env.MPESA_CALLBACK_SECRET = "mpesa-signing-secret";
    const body = { Body: { stkCallback: { CheckoutRequestID: "checkout-ref", ResultCode: 0 } } };
    const signature = createHmac("sha256", process.env.MPESA_CALLBACK_SECRET)
      .update(JSON.stringify(body))
      .digest("hex");

    const response = await request(app)
      .post("/payments/callback/mpesa")
      .set("x-mpesa-signature", `sha256=${signature}`)
      .send(body);

    expect(response.status).toBe(200);
    expect(mockedPaymentService.handleMpesaCallback).toHaveBeenCalledTimes(1);
  });

  it("rejects a callback with an invalid MPESA_CALLBACK_SECRET signature", async () => {
    process.env.MPESA_CALLBACK_SECRET = "mpesa-signing-secret";

    const response = await request(app)
      .post("/payments/callback/mpesa")
      .set("x-mpesa-signature", "invalid-signature")
      .send({ Body: { stkCallback: { CheckoutRequestID: "checkout-ref", ResultCode: 0 } } });

    expect(response.status).toBe(401);
  });
});
