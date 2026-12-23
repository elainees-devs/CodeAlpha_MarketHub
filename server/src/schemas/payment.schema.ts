import { z } from "zod";
import { PAYMENT_PROVIDERS, PAYMENT_STATUS } from "../utils";

export const PaymentSchema = z.object({
  id: z.number(),
  order_id: z.number(),
  customer_id: z.number().nullable().optional(),
  provider: z.enum(PAYMENT_PROVIDERS),
  amount: z.number().positive(),
  status: z.enum(PAYMENT_STATUS),
  transaction_ref: z.string(),
  attempt_count: z.number().int().min(1),
  created_at: z.coerce.date(),
  updated_at: z.coerce.date().optional(),
});

export const CreatePaymentSchema = z.object({
  provider: z.literal("MPESA"),
  idempotency_key: z.string().trim().min(16).max(128).optional(),
  phone: z.string().trim().min(9).max(15),
});

export const UpdatePaymentSchema = z.object({
  status: z.literal("REFUNDED").optional(),
  transaction_ref: z.string().optional(),
  attempt_count: z.number().int().min(1).optional(),
});

export const MpesaCallbackSchema = z.object({
  Body: z.object({
    stkCallback: z.object({
      MerchantRequestID: z.string().trim().min(1).optional(),
      CheckoutRequestID: z.string().trim().min(1),
      ResultCode: z.number().int(),
      ResultDesc: z.string().trim().min(1),
      CallbackMetadata: z.object({
        Item: z.array(z.object({
          Name: z.string().trim().min(1),
          Value: z.union([z.string(), z.number()]),
        })).min(1),
      }).optional(),
    }),
  }),
});

export const DeletePaymentSchema = z.object({
  id: z.number(),
});

export const PaymentResponseSchema = z.object({
  id: z.number(),
  order_id: z.number(),
  customer_id: z.number().nullable().optional(),
  provider: z.enum(PAYMENT_PROVIDERS),
  amount: z.number().positive(),
  status: z.enum(PAYMENT_STATUS),
  transaction_ref: z.string(),
  attempt_count: z.number().int(),
  created_at: z.coerce.date(),
});

export type Payment = z.infer<typeof PaymentSchema>;
export type CreatePaymentInput = z.infer<typeof CreatePaymentSchema>;
export type UpdatePaymentInput = z.infer<typeof UpdatePaymentSchema>;
export type DeletePaymentInput = z.infer<typeof DeletePaymentSchema>;
export type PaymentResponse = z.infer<typeof PaymentResponseSchema>;
