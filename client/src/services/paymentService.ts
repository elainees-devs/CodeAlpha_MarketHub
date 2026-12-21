import { apiClient } from "./apiClient";

export type PaymentMethod = "MPESA" | "COD";

export type PaymentStatus =
  | "PENDING"
  | "PROCESSING"
  | "UNKNOWN"
  | "SUCCESS"
  | "COMPLETED"
  | "FAILED"
  | "REFUNDED"
  | "CANCELLED";

export type Payment = {
  id: number;
  order_id: number;
  customer_id?: number;
  provider: PaymentMethod;
  amount: number;
  status: PaymentStatus;
  transaction_ref: string;
  attempt_count: number;
  created_at: string;
};

class PaymentApi {
  async createPayment(
    orderId: number,
    data: { provider: PaymentMethod; phone: string },
    options?: { idempotencyKey?: string },
  ): Promise<Payment> {
    const response = await apiClient.post(`/payments/order/${orderId}`, data, {
      headers: options?.idempotencyKey
        ? { "Idempotency-Key": options.idempotencyKey }
        : undefined,
    });

    return response.data.data;
  }

  async getPaymentStatusForOrder(orderId: number): Promise<Payment | null> {
    const response = await apiClient.get(`/payments/order/${orderId}/status`);
    return response.data.data ?? null;
  }
}

export const paymentApi = new PaymentApi();
