import { prisma, ApiError } from "../utils";
import { order_status, shipment_status } from "@prisma/client";
import { Decimal } from "@prisma/client/runtime/library";
import { randomUUID } from "crypto";

import {
  OrderResponse,
  CreateOrderInput,
  UpdateOrderInput,
} from "../schemas/order.schema";

import { mapOrder, OrderEntity } from "../mappers/order.mapper";
import { auditLogService } from "./auditLog.service";
import {
  calculateCheckoutPricing,
  CheckoutPricing,
} from "../utils/checkoutPricing";

class OrderService {
  private aggregateCartItems(items: CreateOrderInput["cartItems"]): CreateOrderInput["cartItems"] {
    const grouped = new Map<number, number>();

    for (const item of items) {
      grouped.set(item.product_id, (grouped.get(item.product_id) ?? 0) + item.quantity);
    }

    return Array.from(grouped.entries()).map(([product_id, quantity]) => ({
      product_id,
      quantity,
    }));
  }

  private serializePricing(pricing: CheckoutPricing) {
    return {
      subtotal: Number(pricing.subtotal),
      discount: Number(pricing.discount),
      tax: Number(pricing.tax),
      shipping: Number(pricing.shipping),
      total: Number(pricing.total),
      items: pricing.items.map((item) => ({
        ...item,
        unit_price: Number(item.unit_price),
        subtotal: Number(item.subtotal),
        discount: Number(item.discount),
        total: Number(item.total),
      })),
    };
  }
  // =====================================================
  // GET ORDER BY ID
  // =====================================================
  async getOrderById(id: number): Promise<OrderResponse> {
  if (!id || isNaN(id)) {
    throw new ApiError(400, "Valid Order ID is required");
  }

  const order = await prisma.orders.findUnique({
    where: {
      id,
    },
    include: {
      order_items: {
        include: {
          products: true,
        },
      },
    },
  });

  if (!order) {
    throw new ApiError(404, "Order not found");
  }

  return mapOrder(order as OrderEntity);
}
  // =====================================================
  // GET USER ORDERS
  // =====================================================
  async getAllOrders(page = 1, limit = 10): Promise<{ data: OrderResponse[]; meta: { total: number; page: number; limit: number; totalPages: number } }> {
    const skip = (page - 1) * limit;
    const [orders, total] = await Promise.all([
      prisma.orders.findMany({
        orderBy: { created_at: "desc" },
        skip,
        take: limit,
        include: { order_items: true },
      }),
      prisma.orders.count(),
    ]);
    return {
      data: orders.map((order) => mapOrder(order as OrderEntity)),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async getUserOrders(
    user_id: number,
    page = 1,
    limit = 10
  ): Promise<{
    data: OrderResponse[];
    meta: {
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    };
  }> {
    const skip = (page - 1) * limit;

    const [orders, total] = await Promise.all([
      prisma.orders.findMany({
        where: { user_id },
        orderBy: { created_at: "desc" },
        skip,
        take: limit,
        include: { order_items: true },
      }),
      prisma.orders.count({ where: { user_id } }),
    ]);

    return {
      data: orders.map((o) => mapOrder(o as OrderEntity)),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  // =====================================================
  // CREATE BASE ORDER
  // =====================================================
  async createBaseOrder(
    data: {
      user_id?: number;
      total: Decimal;
      status?: order_status;
      shipping_address?: string;
      phone?: string;
      customer_name?: string;
      customer_email?: string;
    },
    changed_by?: number,
    session_id?: string
  ): Promise<OrderResponse> {
    const order = await prisma.orders.create({
      data: {
        user_id: data.user_id ?? null,
        total: data.total,
        status: data.status ?? order_status.PENDING,
        shipping_address: data.shipping_address ?? null,
        phone: data.phone ?? null,
        customer_name: data.customer_name ?? null,
        customer_email: data.customer_email ?? null,
      },
      include: { order_items: true },
    });

    await auditLogService.createAuditLog({
      table_name: "orders",
      record_id: order.id,
      action: "CREATE",
      changed_by,
      session_id,
      old_data: null,
      new_data: order,
    });

    return mapOrder(order as OrderEntity);
  }

  // =====================================================
  // UPDATE ORDER
  // =====================================================
  async updateOrder(
    id: number,
    data: UpdateOrderInput,
    changed_by?: number,
    session_id?: string
  ): Promise<OrderResponse> {
    const exists = await prisma.orders.findUnique({ where: { id } });

    if (!exists) {
      throw new ApiError(404, "Order not found");
    }

    const order = await prisma.orders.update({
      where: { id },
      data: {
        ...(data.status && { status: data.status as order_status }),
        ...(data.shipping_address !== undefined && {
          shipping_address: data.shipping_address,
        }),
        ...(data.phone !== undefined && { phone: data.phone }),
        ...(data.customer_name !== undefined && {
          customer_name: data.customer_name,
        }),
        ...(data.customer_email !== undefined && {
          customer_email: data.customer_email,
        }),
      },
      include: { order_items: true },
    });

    await auditLogService.createAuditLog({
      table_name: "orders",
      record_id: id,
      action: "UPDATE",
      changed_by,
      session_id,
      old_data: exists,
      new_data: order,
    });

    return mapOrder(order as OrderEntity);
  }

  // =====================================================
  // CANCEL ORDER
  // =====================================================
  async cancelOrder(
    id: number,
    changed_by?: number,
    session_id?: string
  ): Promise<OrderResponse> {
    const order = await prisma.orders.findUnique({ where: { id } });

    if (!order) {
      throw new ApiError(404, "Order not found");
    }

    if (
      order.status === order_status.SHIPPED ||
      order.status === order_status.DELIVERED
    ) {
      throw new ApiError(400, "Cannot cancel shipped/delivered order");
    }

    const updated = await prisma.orders.update({
      where: { id },
      data: { status: order_status.CANCELLED },
      include: { order_items: true },
    });

    await auditLogService.createAuditLog({
      table_name: "orders",
      record_id: id,
      action: "UPDATE",
      changed_by,
      session_id,
      old_data: order,
      new_data: updated,
    });

    return mapOrder(updated as OrderEntity);
  }

  // =====================================================
  // DELETE ORDER
  // =====================================================
  async deleteOrder(
    id: number,
    changed_by?: number,
    session_id?: string,
    allowNonPending: boolean = false
  ): Promise<void> {
    const exists = await prisma.orders.findUnique({ where: { id } });

    if (!exists) {
      throw new ApiError(404, "Order not found");
    }

    if (!allowNonPending && exists.status !== order_status.PENDING) {
      throw new ApiError(400, "Only pending orders can be deleted");
    }

    await prisma.orders.delete({ where: { id } });

    await auditLogService.createAuditLog({
      table_name: "orders",
      record_id: id,
      action: "DELETE",
      changed_by,
      session_id,
      old_data: exists,
      new_data: null,
    });
  }

  // =====================================================
  // QUOTE CHECKOUT
  // =====================================================
  async quoteCheckout(data: CreateOrderInput) {
    const aggregatedCartItems = this.aggregateCartItems(data.cartItems);
    const productIds = aggregatedCartItems.map((item) => item.product_id);
    const products = await prisma.products.findMany({
      where: { id: { in: productIds } },
      include: { discounts: true },
    });
    const productMap = new Map(products.map((product) => [product.id, product]));

    for (const item of aggregatedCartItems) {
      const product = productMap.get(item.product_id);
      if (!product) {
        throw new ApiError(404, `Product ${item.product_id} not found`);
      }
      if (product.stock < item.quantity) {
        throw new ApiError(400, `Insufficient stock for ${product.name}`);
      }
    }

    return this.serializePricing(
      calculateCheckoutPricing(aggregatedCartItems, products),
    );
  }

  // =====================================================
  // PLACE ORDER (CHECKOUT)
  // =====================================================
  async placeOrder(data: CreateOrderInput): Promise<OrderResponse> {
    try {
      return await prisma.$transaction(async (tx) => {
        const aggregatedCartItems = this.aggregateCartItems(data.cartItems);

        if (data.checkout_idempotency_key && data.user_id) {
          const existing = await tx.orders.findFirst({
            where: {
              user_id: data.user_id,
              checkout_idempotency_key: data.checkout_idempotency_key,
            },
            include: { order_items: true },
          });
          if (existing) return mapOrder(existing as OrderEntity);
        }

        const productIds = aggregatedCartItems.map((item) => item.product_id);
        const products = await tx.products.findMany({
          where: { id: { in: productIds } },
          include: { discounts: true },
        });
        const productMap = new Map(products.map((product) => [product.id, product]));

        for (const item of aggregatedCartItems) {
          const product = productMap.get(item.product_id);
          if (!product) {
            throw new ApiError(404, `Product ${item.product_id} not found`);
          }
        }

        const pricing = calculateCheckoutPricing(aggregatedCartItems, products);
        const orderItems = aggregatedCartItems.map((item) => ({
          product_id: item.product_id,
          quantity: item.quantity,
          price: productMap.get(item.product_id)!.price,
        }));

        for (const item of aggregatedCartItems) {
          const decremented = await tx.products.updateMany({
            where: {
              id: item.product_id,
              stock: { gte: item.quantity },
            },
            data: {
              stock: { decrement: item.quantity },
            },
          });

          if (decremented.count !== 1) {
            const product = productMap.get(item.product_id);
            throw new ApiError(400, `Insufficient stock for ${product?.name ?? `product ${item.product_id}`}`);
          }
        }

        const order = await tx.orders.create({
          data: {
            user_id: data.user_id ?? null,
            checkout_idempotency_key: data.checkout_idempotency_key ?? null,
            subtotal: pricing.subtotal,
            discount: pricing.discount,
            tax: pricing.tax,
            shipping: pricing.shipping,
            total: pricing.total,
            status: order_status.PENDING,
            shipping_address: data.shipping_address ?? null,
            phone: data.phone ?? null,
            customer_name: data.customer_name ?? null,
            customer_email: data.customer_email ?? null,
          },
        });

        await tx.order_items.createMany({
          data: orderItems.map((item) => ({ ...item, order_id: order.id })),
        });

        if (data.shipping_address && data.city && data.phone) {
          await tx.shipments.create({
            data: {
              order_id: order.id,
              address: data.shipping_address,
              city: data.city,
              phone: data.phone,
              status: shipment_status.PENDING,
              tracking_number: `MKT-${randomUUID().slice(0, 8).toUpperCase()}`,
            },
          });
        }

        if (data.payment_method === "COD" && data.user_id) {
          await tx.payments.create({
            data: {
              order_id: order.id,
              customer_id: data.user_id,
              provider: "COD",
              amount: pricing.total,
              currency: "KES",
              status: "PENDING",
              transaction_ref: `COD-${order.id}-${randomUUID()}`,
              attempt_count: 1,
            },
          });
          await tx.orders.update({
            where: { id: order.id },
            data: { status: order_status.CONFIRMED },
          });
        }

        if (data.user_id) {
          const cart = await tx.carts.findFirst({
            where: { user_id: data.user_id },
          });
          if (cart) {
            await tx.cart_items.deleteMany({ where: { cart_id: cart.id } });
          }
        }

        const finalOrder = await tx.orders.findUnique({
          where: { id: order.id },
          include: { order_items: true },
        });

        return mapOrder(finalOrder as OrderEntity);
      });
    } catch (error: unknown) {
      if (
        data.checkout_idempotency_key &&
        data.user_id &&
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "P2002"
      ) {
        const existing = await prisma.orders.findFirst({
          where: {
            user_id: data.user_id,
            checkout_idempotency_key: data.checkout_idempotency_key,
          },
          include: { order_items: true },
        });
        if (existing) return mapOrder(existing as OrderEntity);
      }
      throw error;
    }
  }
}

export const orderService = new OrderService();