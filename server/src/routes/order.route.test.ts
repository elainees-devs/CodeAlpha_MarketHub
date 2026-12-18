import express, { NextFunction, Request, Response } from "express";
import request from "supertest";
import orderRouter from "./order.route";
import { orderService } from "../services";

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
  orderService: {
    quoteCheckout: jest.fn(),
    placeOrder: jest.fn(),
  },
}));

const mockedOrderService = orderService as jest.Mocked<typeof orderService>;

const app = express();
app.use(express.json());
app.use("/orders", orderRouter);
app.use((error: any, _req: Request, res: Response, _next: NextFunction) => {
  res.status(error.statusCode || 500).json({ success: false });
});

describe("POST /orders/checkout", () => {
  const checkoutPayload = {
    shipping_address: "123 Market Street",
    phone: "+254700000000",
    customer_name: "Test Customer",
    customer_email: "customer@example.com",
    city: "Nairobi",
    cartItems: [{ product_id: 12, quantity: 2 }],
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns server-calculated pricing from the quote endpoint", async () => {
    const pricing = {
      subtotal: 2500,
      discount: 250,
      tax: 0,
      shipping: 0,
      total: 2250,
      items: [],
    };
    mockedOrderService.quoteCheckout.mockResolvedValue(pricing);

    const response = await request(app)
      .post("/orders/checkout/quote")
      .send(checkoutPayload);

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual(pricing);
    expect(mockedOrderService.quoteCheckout).toHaveBeenCalledWith({
      user_id: 7,
      ...checkoutPayload,
    });
  });

  it("returns 201 for a valid checkout without client-submitted prices", async () => {
    mockedOrderService.placeOrder.mockResolvedValue({
      id: 41,
      user_id: 7,
      total: 2500,
      status: "PENDING",
      order_items: [
        {
          id: 91,
          order_id: 41,
          product_id: 12,
          quantity: 2,
          price: 1250,
        },
      ],
      created_at: new Date(),
    } as any);

    const response = await request(app)
      .post("/orders/checkout")
      .set("Idempotency-Key", "checkout-0123456789")
      .send(checkoutPayload);

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      success: true,
      data: { id: 41, total: 2500 },
    });
    expect(mockedOrderService.placeOrder).toHaveBeenCalledWith({
      user_id: 7,
      checkout_idempotency_key: "checkout-0123456789",
      ...checkoutPayload,
    });
  });

  it("rejects fractional quantities before creating an order", async () => {
    const response = await request(app)
      .post("/orders/checkout")
      .send({
        ...checkoutPayload,
        cartItems: [{ product_id: 12, quantity: 1.5 }],
      });

    expect(response.status).toBe(400);
    expect(mockedOrderService.placeOrder).not.toHaveBeenCalled();
  });
});
