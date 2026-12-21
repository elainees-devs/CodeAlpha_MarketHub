import { Decimal } from "@prisma/client/runtime/library";
import { IPayment } from "../types/interfaces.types";
import { payment_provider, payment_status } from "@prisma/client";

/**
 * DB Entity (Prisma / raw DB type)
 */
export type PaymentEntity = {
  id: number;
  order_id: number;
  customer_id: number | null;
  provider: payment_provider;
  amount: Decimal;
  status: payment_status;
  transaction_ref: string;
  c2b_payment_reference?: string | null;
  attempt_count: number;
  created_at: Date;
};

/**
 * Map DB Payment → API Payment (IPayment)
 */
export const mapPayment = (payment: PaymentEntity): IPayment => {
  return {
    id: payment.id,
    order_id: payment.order_id,
    customer_id: payment.customer_id ?? undefined,
    amount: payment.amount.toNumber(),
    provider: payment.provider,
    status: payment.status,
    transaction_ref: payment.transaction_ref,
    c2b_payment_reference: payment.c2b_payment_reference ?? undefined,
    c2b_paybill_number: payment.provider === "MPESA_C2B" ? process.env.MPESA_SHORTCODE : undefined,
    c2b_amount: payment.provider === "MPESA_C2B" ? payment.amount.toNumber() : undefined,
    attempt_count: payment.attempt_count,
    created_at: payment.created_at,
  };
};