import { apiClient } from "./apiClient";

export type C2bTransaction = {
  id: number;
  payment_id: number | null;
  order_id: number | null;
  transaction_id: string;
  transaction_type: "VALIDATION" | "CONFIRMATION";
  transaction_time: string | null;
  transaction_amount: number;
  business_shortcode: string;
  bill_reference: string;
  phone_number: string | null;
  processing_status: "RECEIVED" | "VALIDATED" | "PROCESSED" | "AMOUNT_MISMATCH" | "UNKNOWN_REFERENCE" | "DUPLICATE" | "FAILED";
  reconciliation_reason: string | null;
  created_at: string;
  updated_at: string;
};

export type C2bTransactionMeta = {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

class C2bAdminService {
  async list(status?: string, page = 1, limit = 20) {
    const response = await apiClient.get("/payments/c2b/transactions", {
      params: { status, page, limit },
    });
    return {
      data: response.data.data as C2bTransaction[],
      meta: response.data.meta as C2bTransactionMeta,
    };
  }

  async reconcile(transactionId: string, input: { order_id: number; amount: number; evidence: string; reason: string }) {
    const response = await apiClient.post(
      `/payments/c2b/transactions/${encodeURIComponent(transactionId)}/reconcile`,
      input,
    );
    return response.data.data as C2bTransaction;
  }
}

export const c2bAdminService = new C2bAdminService();
