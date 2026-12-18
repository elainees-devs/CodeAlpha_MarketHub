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
    createPayment: jest.fn(),
    getPaymentStatusForOrder: jest.fn(),
    handleMpesaCallback: jest.fn(),
    markPaymentSuccess: jest.fn(),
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

  it("returns the owned order payment status", async () => {
    mockedPaymentService.getPaymentStatusForOrder.mockResolvedValue(null);

    const response = await request(app).get("/payments/order/41/status");

    expect(response.status).toBe(200);
    expect(mockedPaymentService.getPaymentStatusForOrder).toHaveBeenCalledWith(41, 7);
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
    delete process.env.MPESA_CALLBACK_TOKEN;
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
    delete process.env.MPESA_CALLBACK_SECRET;
  });

  it("rejects a callback with an invalid MPESA_CALLBACK_SECRET signature", async () => {
    process.env.MPESA_CALLBACK_SECRET = "mpesa-signing-secret";

    const response = await request(app)
      .post("/payments/callback/mpesa")
      .set("x-mpesa-signature", "invalid-signature")
      .send({ Body: { stkCallback: { CheckoutRequestID: "checkout-ref", ResultCode: 0 } } });

    expect(response.status).toBe(401);
    delete process.env.MPESA_CALLBACK_SECRET;
  });
});
