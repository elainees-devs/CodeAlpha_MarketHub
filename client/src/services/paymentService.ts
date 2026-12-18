import { apiClient } from "./apiClient";

export type PaymentMethod = "MPESA" | "STRIPE" | "COD";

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
  provider: Exclude<PaymentMethod, "COD">;
  amount: number;
  status: PaymentStatus;
  transaction_ref: string;
  attempt_count: number;
  created_at: string;
};

type CreatePaymentPayload = {
  provider: Exclude<PaymentMethod, "COD">;
  phone?: string;
};

class PaymentApi {
  async createPayment(orderId: number, payload: CreatePaymentPayload): Promise<Payment> {
    const response = await apiClient.post(`/payments/order/${orderId}`, payload);
    return response.data.data;
  }

  async getPaymentStatus(paymentId: number): Promise<Payment> {
    const response = await apiClient.get(`/payments/${paymentId}`);
    return response.data.data;
  }

  async getPaymentStatusForOrder(orderId: number): Promise<Payment | null> {
    const response = await apiClient.get(`/payments/order/${orderId}/status`);
    return response.data.data;
  }
}

export const paymentApi = new PaymentApi();
