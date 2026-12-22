import { z } from "zod";
import { PAYMENT_PROVIDERS, PAYMENT_STATUS } from "../utils";
import { Decimal } from "decimal.js";


/**
 * =========================
 * Payment Schema
 * =========================
 */

// DB Payment Schema (internal)
export const PaymentSchema = z.object({
  id: z.number(),
  order_id: z.number(),
  customer_id: z.number().nullable().optional(),
  provider: z.enum(PAYMENT_PROVIDERS),
  amount: z.number().positive(), // Decimal -> number in app layer
  status: z.enum(PAYMENT_STATUS),
  transaction_ref: z.string(),
  attempt_count: z.number().int().min(1),
  created_at: z.coerce.date(),
  updated_at: z.coerce.date().optional(),
});

/**
 * Create Payment Schema
 */
export const CreatePaymentSchema = z.object({
  provider: z.enum(PAYMENT_PROVIDERS),
  idempotency_key: z.string().trim().min(16).max(128).optional(),
  phone: z.string().trim().min(1).optional(),
});

/**
 * Update Payment Schema
 */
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

export const C2bCallbackSchema = z.object({
  TransactionType: z.union([z.string(), z.number()]).transform((value) => String(value).trim()).refine((value) => value.length > 0),
  TransID: z.union([z.string(), z.number()]).transform((value) => String(value).trim()).refine((value) => /^[A-Z0-9][A-Z0-9-]{3,63}$/i.test(value)),
  TransTime: z.union([z.string(), z.number()]).transform((value) => String(value).trim()).refine((value) => /^\d{14}$/.test(value)),
  TransAmount: z.union([z.string(), z.number()]).transform((value) => Number(value)).refine((value) => Number.isFinite(value) && Number.isInteger(value) && value > 0 && value <= 100000000),
  BusinessShortCode: z.union([z.string(), z.number()]).transform((value) => String(value).trim()).refine((value) => /^\d{5,12}$/.test(value)),
  BillRefNumber: z.union([z.string(), z.number()]).transform((value) => String(value).trim()).refine((value) => /^[A-Z0-9][A-Z0-9_-]{0,63}$/i.test(value)),
  MSISDN: z.union([z.string(), z.number()]).transform((value) => String(value).trim()).refine((value) => /^\d{9,15}$/.test(value)).optional(),
  InvoiceNumber: z.union([z.string(), z.number()]).transform((value) => String(value).trim()).optional(),
  OrgAccountBalance: z.union([z.string(), z.number()]).transform((value) => String(value).trim()).optional(),
  ThirdPartyTransID: z.union([z.string(), z.number()]).transform((value) => String(value).trim()).optional(),
  FirstName: z.string().trim().optional(),
  MiddleName: z.string().trim().optional(),
  LastName: z.string().trim().optional(),
});

export type C2bCallbackInput = z.infer<typeof C2bCallbackSchema>;

/**
 * Delete Payment Schema
 */
export const DeletePaymentSchema = z.object({
  id: z.number(),
});

/**
 * Payment Response Schema
 */
export const PaymentResponseSchema = z.object({
  id: z.number(),
  order_id: z.number(),
  customer_id: z.number().nullable().optional(),
  provider: z.enum(PAYMENT_PROVIDERS),
  amount: z.number().positive(),
  status: z.enum(PAYMENT_STATUS),
  transaction_ref: z.string(),
  c2b_payment_reference: z.string().optional(),
  c2b_paybill_number: z.string().optional(),
  c2b_amount: z.number().positive().optional(),
  attempt_count: z.number().int(),
  created_at: z.coerce.date(),
});

export const ManualC2bReconciliationSchema = z.object({
  order_id: z.number().int().positive(),
  amount: z.number().int().positive().max(100000000),
  evidence: z.string().trim().min(3).max(2000),
  reason: z.string().trim().min(3).max(1000),
});

export type Payment = z.infer<typeof PaymentSchema>;
export type CreatePaymentInput = z.infer<typeof CreatePaymentSchema>;
export type UpdatePaymentInput = z.infer<typeof UpdatePaymentSchema>;
export type DeletePaymentInput = z.infer<typeof DeletePaymentSchema>;
export type PaymentResponse = z.infer<typeof PaymentResponseSchema>;