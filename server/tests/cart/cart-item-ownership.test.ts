export {};

jest.mock("../../src/utils", () => {
  const mockPrisma = {
    carts: {
      findFirst: jest.fn(),
      create: jest.fn(),
    },
    cart_items: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      deleteMany: jest.fn(),
    },
    products: {
      findUnique: jest.fn(),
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
const { cartItemService } = require("../../src/services/cartItem.service");

const mockPrisma = prismaClient;

describe("Cart item ownership authorization", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("rejects getCartItemById when cart item belongs to a different user", async () => {
    mockPrisma.cart_items.findUnique.mockResolvedValue({
      id: 11,
      cart_id: 41,
      product_id: 9,
      quantity: 1,
      created_at: new Date(),
      deleted_at: null,
      carts: { user_id: 99 },
    });

    await expect(cartItemService.getCartItemById(11, 7)).rejects.toMatchObject({ statusCode: 403 });
  });

  it("scopes getCartItems to the authenticated user cart", async () => {
    mockPrisma.cart_items.findMany.mockResolvedValue([
      {
        id: 1,
        cart_id: 50,
        product_id: 100,
        quantity: 2,
        created_at: new Date("2026-12-22T00:00:00.000Z"),
        deleted_at: null,
      },
    ]);

    const result = await cartItemService.getCartItems(7);

    expect(result).toHaveLength(1);
    expect(mockPrisma.cart_items.findMany).toHaveBeenCalledWith({
      where: {
        carts: {
          user_id: 7,
        },
      },
      orderBy: { created_at: "desc" },
    });
  });

  it("rejects deleteItem when cart item does not belong to caller", async () => {
    mockPrisma.cart_items.findUnique.mockResolvedValue({
      id: 14,
      cart_id: 70,
      product_id: 10,
      quantity: 1,
      created_at: new Date(),
      deleted_at: null,
      carts: { user_id: 88 },
    });

    await expect(cartItemService.deleteItem({ id: 14 }, 7)).rejects.toMatchObject({ statusCode: 403 });
    expect(mockPrisma.cart_items.delete).not.toHaveBeenCalled();
  });

  it("uses caller cart ownership during removeItem by product_id", async () => {
    mockPrisma.carts.findFirst.mockResolvedValue({ id: 41 });
    mockPrisma.cart_items.findFirst.mockResolvedValue(null);

    await expect(cartItemService.removeItem({ product_id: 10 }, 7)).rejects.toMatchObject({ statusCode: 404 });
    expect(mockPrisma.cart_items.findFirst).toHaveBeenCalledWith({
      where: {
        cart_id: 41,
        product_id: 10,
      },
    });
  });

  it("rejects updateQuantity when requested quantity exceeds product stock", async () => {
    mockPrisma.cart_items.findUnique.mockResolvedValue({
      id: 14,
      cart_id: 70,
      product_id: 10,
      quantity: 1,
      created_at: new Date(),
      deleted_at: null,
      carts: { user_id: 7 },
    });
    mockPrisma.products.findUnique.mockResolvedValue({
      id: 10,
      name: "Limited Product",
      stock: 2,
      deleted_at: null,
    });

    await expect(
      cartItemService.updateQuantity(14, { quantity: 3 }, 7),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(mockPrisma.cart_items.update).not.toHaveBeenCalled();
  });
});
