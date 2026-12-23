import { Decimal } from "@prisma/client/runtime/library";
import { IPayment } from "../types/interfaces.types";
import { payment_provider, payment_status } from "@prisma/client";

export type PaymentEntity = {
  id: number;
  order_id: number;
  customer_id: number | null;
  provider: payment_provider;
  amount: Decimal;
  status: payment_status;
  transaction_ref: string;
  attempt_count: number;
  created_at: Date;
  paid_at?: Date | null;
  cod_collected_by?: number | null;
  cod_collected_at?: Date | null;
};

export const mapPayment = (payment: PaymentEntity): IPayment => {
  return {
    id: payment.id,
    order_id: payment.order_id,
    customer_id: payment.customer_id ?? undefined,
    amount: payment.amount.toNumber(),
    provider: payment.provider,
    status: payment.status,
    transaction_ref: payment.transaction_ref,
    attempt_count: payment.attempt_count,
    created_at: payment.created_at,
    paid_at: payment.paid_at ?? undefined,
    cod_collected_by: payment.cod_collected_by ?? undefined,
    cod_collected_at: payment.cod_collected_at ?? undefined,
  };
};
