import { Decimal } from "@prisma/client/runtime/library";
import { prisma } from "../utils";
import { orderService } from "./order.service";

jest.mock("../utils", () => {
  const actual = jest.requireActual("../utils");

  return {
    ...actual,
    prisma: {
      $transaction: jest.fn(),
    },
  };
});

jest.mock("../mappers/order.mapper", () => ({
  mapOrder: jest.fn((order) => order),
}));

describe("OrderService checkout pricing", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.CHECKOUT_SHIPPING_FEE;
  });

  it("returns the existing order for a repeated checkout key", async () => {
    const existingOrder = {
      id: 41,
      user_id: 7,
      checkout_idempotency_key: "checkout-0123456789",
      order_items: [],
    };
    const transaction = {
      orders: {
        findFirst: jest.fn().mockResolvedValue(existingOrder),
      },
      products: {
        findMany: jest.fn(),
      },
    };

    (prisma.$transaction as jest.Mock).mockImplementation((callback) =>
      callback(transaction),
    );

    const result = await orderService.placeOrder({
      user_id: 7,
      checkout_idempotency_key: "checkout-0123456789",
      shipping_address: "123 Market Street",
      phone: "254700000000",
      customer_name: "Test Customer",
      customer_email: "customer@example.com",
      city: "Nairobi",
      cartItems: [{ product_id: 12, quantity: 2 }],
    });

    expect(result).toEqual(existingOrder);
    expect(transaction.orders.findFirst).toHaveBeenCalledWith({
      where: {
        user_id: 7,
        checkout_idempotency_key: "checkout-0123456789",
      },
      include: { order_items: true },
    });
    expect(transaction.products.findMany).not.toHaveBeenCalled();
  });

  it("creates a pending COD payment and confirms the order in the same transaction", async () => {
    const transaction = {
      products: {
        findMany: jest.fn().mockResolvedValue([{
          id: 12,
          name: "COD Product",
          stock: 10,
          price: new Decimal("1250.00"),
          discounts: [],
        }]),
        update: jest.fn().mockResolvedValue({}),
      },
      orders: {
        create: jest.fn().mockResolvedValue({ id: 41 }),
        update: jest.fn().mockResolvedValue({ id: 41, status: "CONFIRMED" }),
        findUnique: jest.fn().mockResolvedValue({ id: 41, order_items: [] }),
      },
      order_items: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
      shipments: { create: jest.fn().mockResolvedValue({ id: 8 }) },
      payments: { create: jest.fn().mockResolvedValue({ id: 9, status: "PENDING" }) },
      carts: { findFirst: jest.fn().mockResolvedValue(null) },
      cart_items: { deleteMany: jest.fn() },
    };

    (prisma.$transaction as jest.Mock).mockImplementation((callback) => callback(transaction));

    await orderService.placeOrder({
      user_id: 7,
      payment_method: "COD",
      shipping_address: "123 Market Street",
      phone: "254700000000",
      customer_name: "Test Customer",
      customer_email: "customer@example.com",
      city: "Nairobi",
      cartItems: [{ product_id: 12, quantity: 1 }],
    });

    expect(transaction.payments.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        order_id: 41,
        customer_id: 7,
        provider: "COD",
        status: "PENDING",
        amount: new Decimal("1250.00"),
      }),
    });
    expect(transaction.orders.update).toHaveBeenCalledWith({
      where: { id: 41 },
      data: { status: "CONFIRMED" },
    });
  });

  it("does not create a COD payment for guest checkout without a user id", async () => {
    const transaction = {
      products: {
        findMany: jest.fn().mockResolvedValue([{
          id: 12,
          name: "COD Product",
          stock: 10,
          price: new Decimal("1250.00"),
          discounts: [],
        }]),
        update: jest.fn().mockResolvedValue({}),
      },
      orders: {
        create: jest.fn().mockResolvedValue({ id: 41 }),
        update: jest.fn().mockResolvedValue({ id: 41, status: "CONFIRMED" }),
        findUnique: jest.fn().mockResolvedValue({ id: 41, order_items: [] }),
      },
      order_items: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
      shipments: { create: jest.fn().mockResolvedValue({ id: 8 }) },
      payments: { create: jest.fn().mockResolvedValue({ id: 9, status: "PENDING" }) },
      carts: { findFirst: jest.fn().mockResolvedValue(null) },
      cart_items: { deleteMany: jest.fn() },
    };

    (prisma.$transaction as jest.Mock).mockImplementation((callback) => callback(transaction));

    await orderService.placeOrder({
      payment_method: "COD",
      shipping_address: "123 Market Street",
      phone: "254700000000",
      customer_name: "Guest Customer",
      customer_email: "guest@example.com",
      city: "Nairobi",
      cartItems: [{ product_id: 12, quantity: 1 }],
    });

    expect(transaction.payments.create).not.toHaveBeenCalled();
    expect(transaction.orders.update).not.toHaveBeenCalled();
  });

  it("derives item prices, discounts, and order total from PostgreSQL products", async () => {
    const databasePrice = new Decimal("1250.00");
    const transaction = {
      products: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 12,
            name: "Database Product",
            stock: 10,
            price: databasePrice,
            discounts: [
              {
                id: 3,
                discount_type: "PERCENTAGE",
                value: new Decimal("10"),
                start_date: new Date("2020-01-01T00:00:00.000Z"),
                end_date: new Date("2099-12-31T23:59:59.000Z"),
                is_active: true,
              },
            ],
          },
        ]),
        update: jest.fn().mockResolvedValue({}),
      },
      orders: {
        create: jest.fn().mockResolvedValue({ id: 41 }),
        findUnique: jest.fn().mockResolvedValue({
          id: 41,
          order_items: [],
        }),
      },
      order_items: {
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      shipments: {
        create: jest.fn().mockResolvedValue({ id: 8 }),
      },
      carts: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      cart_items: {
        deleteMany: jest.fn(),
      },
    };

    (prisma.$transaction as jest.Mock).mockImplementation((callback) =>
      callback(transaction),
    );

    await orderService.placeOrder({
      user_id: 7,
      shipping_address: "123 Market Street",
      phone: "+254700000000",
      customer_name: "Test Customer",
      customer_email: "customer@example.com",
      city: "Nairobi",
      cartItems: [{ product_id: 12, quantity: 2 }],
    });

    expect(transaction.products.findMany).toHaveBeenCalledWith({
      where: { id: { in: [12] } },
      include: { discounts: true },
    });
    expect(transaction.order_items.createMany).toHaveBeenCalledWith({
      data: [
        {
          product_id: 12,
          quantity: 2,
          price: databasePrice,
          order_id: 41,
        },
      ],
    });
    expect(transaction.orders.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        subtotal: new Decimal("2500.00"),
        discount: new Decimal("250.00"),
        tax: new Decimal("0"),
        shipping: new Decimal("0"),
        total: new Decimal("2250.00"),
      }),
    });
    expect(transaction.shipments.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        order_id: 41,
        address: "123 Market Street",
        city: "Nairobi",
        phone: "+254700000000",
        status: "PENDING",
        tracking_number: expect.stringMatching(/^MKT-[A-Z0-9]{8}$/),
      }),
    });
  });
});
