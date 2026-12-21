import { apiClient } from "./apiClient";

// ==============================
// TYPES
// ==============================

// ==============================
// ORDER ITEM TYPE
// ==============================

export type OrderItem = {
  id: number;
  order_id: number;
  product_id: number;
  quantity: number;
  price: number;
  created_at?: string;
  deleted_at?: string | null;
};

// ==============================
// ORDER TYPE
// ==============================

export type Order = {
  id: number;
  user_id?: number | null;
  subtotal: number;
  discount: number;
  tax: number;
  shipping: number;
  total: number;

  status:
    | "PENDING"
    | "CONFIRMED"
    | "SHIPPED"
    | "DELIVERED"
    | "CANCELLED";

  created_at: string;

  order_items: OrderItem[];
};

// PAYLOAD TYPES
export type CreateOrderPayload = {
  shipping_address: string;
  phone: string;
  customer_name: string;
  customer_email: string;
  city: string;
  payment_method?: "MPESA" | "MPESA_C2B" | "COD";

  cartItems: {
    product_id: number;
    quantity: number;
  }[];
};

export type CheckoutQuotePayload = Pick<CreateOrderPayload, "cartItems">;

export type CheckoutPricing = {
  subtotal: number;
  discount: number;
  tax: number;
  shipping: number;
  total: number;
  items: {
    product_id: number;
    quantity: number;
    unit_price: number;
    subtotal: number;
    discount: number;
    total: number;
  }[];
};

export type UpdateOrderPayload = {
  status?: Order["status"];
  items?: OrderItem[];
};

// ==============================
// ORDER API CLASS
// ==============================

class OrderApi {
  // GET ORDER BY ID
  async getOrderById(id: number): Promise<Order> {
    const res = await apiClient.get(`/orders/${id}`);
    return res.data.data;
  }

  // GET USER ORDERS
  async getUserOrders(userId: number) {
    const res = await apiClient.get(`/orders/user/${userId}`);
    return res.data.data;
  }

  // CREATE BASE ORDER
  async createBaseOrder(data: CreateOrderPayload) {
    const res = await apiClient.post("/orders", data);
    return res.data;
  }

  // CALCULATE CHECKOUT PRICING
  async quoteCheckout(data: CheckoutQuotePayload): Promise<CheckoutPricing> {
    const res = await apiClient.post("/orders/checkout/quote", data);
    return res.data.data;
  }

  // PLACE ORDER (CHECKOUT)
  async placeOrder(
    data: CreateOrderPayload,
    options?: { idempotencyKey?: string },
  ): Promise<{
    success: boolean;
    message: string;
    data: Order;
  }> {
    const res = await apiClient.post("/orders/checkout", data, {
      headers: options?.idempotencyKey
        ? { "Idempotency-Key": options.idempotencyKey }
        : undefined,
    });
    return res.data;
  }

  // UPDATE ORDER (ADMIN / STAFF)
  async updateOrder(id: number, data: UpdateOrderPayload) {
    const res = await apiClient.patch(`/orders/${id}`, data);
    return res.data;
  }

  // CANCEL ORDER
  async cancelOrder(id: number) {
    const res = await apiClient.patch(`/orders/${id}/cancel`);
    return res.data;
  }

  // DELETE ORDER (ADMIN ONLY)
  async deleteOrder(id: number) {
    const res = await apiClient.delete(`/orders/${id}`);
    return res.data;
  }
}

// ==============================
// EXPORT SINGLE INSTANCE
// ==============================

export const orderApi = new OrderApi();