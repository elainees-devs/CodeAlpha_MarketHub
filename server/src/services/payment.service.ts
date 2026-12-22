import { prisma, ApiError } from "../utils";
import {
  normalizeKesAmount,
  kesAmountsMatch,
  MpesaAmountError,
} from "../utils/mpesaAmount";
import {
  PaymentResponse,
  CreatePaymentInput,
  UpdatePaymentInput,
  MpesaCallbackSchema,
  C2bCallbackSchema,
  C2bCallbackInput,
} from "../schemas";

import { PaymentEntity, mapPayment } from "../mappers";
import {
  payment_provider,
  payment_status,
  c2b_transaction_status,
  c2b_transaction_type,
} from "@prisma/client";

import { auditLogService } from "./auditLog.service";
import { createHash, randomUUID } from "crypto";
import axios from "axios";

class PaymentService {
  private getAbandonedPendingThresholdMs(): number {
    const raw = Number(process.env.MPESA_PENDING_RECOVERY_THRESHOLD_MS ?? "120000");
    if (!Number.isFinite(raw) || raw < 60_000) return 120_000;
    return raw;
  }

  private isPaymentReadPrivileged(roleNames: string[]): boolean {
    return roleNames.includes("ADMIN") || roleNames.includes("STAFF");
  }

  private async recordC2bTransaction(db: any, input: {
    paymentId: number | null;
    orderId: number | null;
    transactionId: string;
    transactionType: "VALIDATION" | "CONFIRMATION";
    transactionTime: Date | null;
    transactionAmount: number;
    businessShortcode: string;
    billReference: string;
    phoneNumber?: string | null;
    providerResponse?: unknown;
    processingStatus: "RECEIVED" | "VALIDATED" | "PROCESSED" | "AMOUNT_MISMATCH" | "UNKNOWN_REFERENCE" | "DUPLICATE" | "FAILED";
    reconciliationReason?: string | null;
  }): Promise<void> {
    await db.c2bTransaction.create({
      data: {
        payment_id: input.paymentId,
        order_id: input.orderId,
        transaction_id: input.transactionId,
        transaction_type: c2b_transaction_type[input.transactionType],
        transaction_time: input.transactionTime,
        transaction_amount: input.transactionAmount,
        business_shortcode: input.businessShortcode,
        bill_reference: input.billReference,
        phone_number: input.phoneNumber ?? null,
        provider_response: input.providerResponse ?? undefined,
        processing_status: c2b_transaction_status[input.processingStatus],
        reconciliation_reason: input.reconciliationReason ?? null,
      },
    });
  }

  private async findCallbackEvent(payloadHash: string): Promise<{ id: number; outcome: string } | null> {
    const rows = await prisma.$queryRaw<Array<{ id: number; outcome: string }>>`
      SELECT id, outcome FROM mpesa_callback_events
      WHERE payload_hash = ${payloadHash}
      LIMIT 1
    `;
    return rows[0] ?? null;
  }

  private async recordCallbackEvent(db: any, input: {
    paymentId: number | null;
    checkoutRequestId: string;
    merchantRequestId: string | null;
    providerReference?: string | null;
    payloadHash: string;
    resultCode: number;
    resultDesc: string;
    amount?: number | null;
    phoneNumber?: string | null;
    outcome: string;
  }): Promise<void> {
    await db.$executeRaw`
      INSERT INTO mpesa_callback_events (
        payment_id, checkout_request_id, merchant_request_id,
        provider_reference, payload_hash, result_code, result_desc,
        amount, phone_number, outcome
      ) VALUES (
        ${input.paymentId}, ${input.checkoutRequestId}, ${input.merchantRequestId},
        ${input.providerReference ?? null}, ${input.payloadHash}, ${input.resultCode}, ${input.resultDesc},
        ${input.amount ?? null}, ${input.phoneNumber ?? null}, ${input.outcome}
      )
    `;
  }

  // =====================================================
  // GET PAYMENT BY ID
  // =====================================================
  async getPaymentById(
    id: number,
    actor: { id: number; roles: string[] },
  ): Promise<PaymentResponse> {
    const privileged = this.isPaymentReadPrivileged(actor.roles);
    const payment = privileged
      ? await prisma.payments.findUnique({ where: { id } })
      : await prisma.payments.findFirst({
          where: {
            id,
            orders: { user_id: actor.id },
          },
        });

    if (!payment) {
      throw new ApiError(privileged ? 404 : 403, privileged ? "Payment not found" : "Forbidden");
    }

    return mapPayment(payment as PaymentEntity);
  }

  // =====================================================
  // GET USER PAYMENTS (PAGINATED)
  // =====================================================
  async getUserPayments(
    user_id: number,
    actor: { id: number; roles: string[] },
    page = 1,
    limit = 10,
  ): Promise<{
    data: PaymentResponse[];
    meta: {
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    };
  }> {
    const privileged = this.isPaymentReadPrivileged(actor.roles);
    if (!privileged && actor.id !== user_id) {
      throw new ApiError(403, "Forbidden");
    }

    const skip = (page - 1) * limit;

    const where = {
      orders: {
        user_id,
      },
    };

    const [payments, total] = await Promise.all([
      prisma.payments.findMany({
        where,
        orderBy: {
          created_at: "desc",
        },
        skip,
        take: limit,
      }),
      prisma.payments.count({ where }),
    ]);

    return {
      data: payments.map((p: PaymentEntity) => mapPayment(p)),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  // =====================================================
  // CREATE PAYMENT
  // =====================================================
  async createPayment(
    order_id: number,
    data: CreatePaymentInput & { user_id: number },
    changed_by?: number,
    session_id?: string,
  ): Promise<PaymentResponse> {
    if (!data.idempotency_key) {
      throw new ApiError(400, "Idempotency-Key is required");
    }
    if (
      data.idempotency_key.length < 16 ||
      data.idempotency_key.length > 128 ||
      !/^[-A-Za-z0-9_]+$/.test(data.idempotency_key)
    ) {
      throw new ApiError(400, "Idempotency-Key format is invalid");
    }

    if (data.provider !== "MPESA" && data.provider !== "MPESA_C2B") {
      throw new ApiError(
        503,
        `${data.provider} is not configured for live payments`,
      );
    }

    const required = data.provider === "MPESA_C2B"
      ? ["MPESA_SHORTCODE", "MPESA_C2B_CONFIRMATION_URL", "MPESA_C2B_VALIDATION_URL"]
      : [
          "MPESA_CONSUMER_KEY",
          "MPESA_CONSUMER_SECRET",
          "MPESA_SHORTCODE",
          "MPESA_PASSKEY",
          "MPESA_CALLBACK_URL",
        ];
    const missing = required.filter((name) => !process.env[name]);
    if (missing.length > 0) {
      throw new ApiError(
        503,
        `M-Pesa is not configured. Missing: ${missing.join(", ")}`,
      );
    }

    const initiated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(${order_id}::integer)`;

      const order = await tx.orders.findUnique({ where: { id: order_id } });
      if (!order) throw new ApiError(404, "Order not found");
      let normalizedOrderAmount: number;
      try {
        normalizedOrderAmount = normalizeKesAmount(order.total);
      } catch (error) {
        throw new ApiError(
          400,
          error instanceof MpesaAmountError
            ? `Invalid M-Pesa order amount: ${error.message}`
            : "Invalid M-Pesa order amount",
        );
      }
      if (order.user_id !== data.user_id)
        throw new ApiError(
          403,
          "Forbidden: order does not belong to this user",
        );
      if (order.status === "CANCELLED")
        throw new ApiError(409, "Cannot pay for a cancelled order");

      const existingByKey = await tx.payments.findFirst({
        where: {
          customer_id: data.user_id,
          idempotency_key: data.idempotency_key,
        },
      });
      if (existingByKey) {
        if (
          existingByKey.order_id !== order_id ||
          existingByKey.provider !== (
            data.provider === "MPESA_C2B"
              ? payment_provider.MPESA_C2B
              : payment_provider.MPESA
          ) ||
          !kesAmountsMatch(existingByKey.amount, normalizedOrderAmount) ||
          existingByKey.currency !== "KES"
        ) {
          throw new ApiError(409, "Idempotency-Key was already used for different payment details");
        }
        return { payment: existingByKey, initiate: false };
      }

      const existingCompleted = await tx.payments.findFirst({
        where: {
          order_id,
          status: { in: [payment_status.SUCCESS, payment_status.COMPLETED] },
        },
      });
      if (existingCompleted)
        throw new ApiError(409, "This order has already been paid");

      const unresolved = await tx.payments.findFirst({
        where: {
          order_id,
          provider: { in: [payment_provider.MPESA, payment_provider.MPESA_C2B] },
          status: {
            in: [
              payment_status.PENDING,
              payment_status.PROCESSING,
              payment_status.UNKNOWN,
            ],
          },
        },
        orderBy: { created_at: "desc" },
      });
      if (unresolved) {
        if (unresolved.status === payment_status.UNKNOWN) {
          throw new ApiError(
            409,
            "This payment remains UNKNOWN; reconciliation must complete before another charge attempt",
          );
        }
        throw new ApiError(409, "This order already has an unresolved M-Pesa payment attempt");
      }

      const latestAttempt = await tx.payments.findFirst({
        where: {
          order_id,
          provider: { in: [payment_provider.MPESA, payment_provider.MPESA_C2B] },
        },
        orderBy: { created_at: "desc" },
        select: { attempt_count: true },
      });

      const payment = await tx.payments.create({
        data: {
          order_id,
          amount: order.total,
          customer_id: data.user_id,
          idempotency_key: data.idempotency_key,
          provider: data.provider === "MPESA_C2B"
            ? payment_provider.MPESA_C2B
            : payment_provider.MPESA,
          transaction_ref: randomUUID(),
          status: payment_status.PENDING,
          attempt_count: latestAttempt ? latestAttempt.attempt_count + 1 : 1,
        },
      });

      if (data.provider === "MPESA_C2B") {
        const c2bReference = `MH${order_id.toString().padStart(6, "0")}${randomUUID().replace(/[^A-Z0-9]/gi, "").slice(0, 8).toUpperCase()}`;
        const withReference = await tx.payments.update({
          where: { id: payment.id },
          data: { c2b_payment_reference: c2bReference },
        });
        return { payment: withReference, initiate: true };
      }

      return { payment, initiate: true };
    });

    if (!initiated.initiate)
      return mapPayment(initiated.payment as PaymentEntity);

    const payment = initiated.payment;
    if (data.provider === "MPESA") {
      try {
        const mpesaPayment = await this.initiateMpesaStkPush(
          payment,
          data.phone,
          payment.amount,
        );
        await prisma.payments.update({
          where: { id: payment.id },
          data: {
            status: payment_status.PROCESSING,
            transaction_ref: mpesaPayment.checkoutRequestId,
            merchant_request_id: mpesaPayment.merchantRequestId,
            checkout_request_id: mpesaPayment.checkoutRequestId,
          },
        });
        payment.transaction_ref = mpesaPayment.checkoutRequestId;
        payment.status = payment_status.PROCESSING;
      } catch (error: unknown) {
        if (error instanceof ApiError && error.statusCode === 400) {
          await prisma.payments.update({
            where: { id: payment.id },
            data: {
              status: payment_status.FAILED,
              failure_reason: error.message,
            },
          });
        } else {
          await prisma.payments.update({
            where: { id: payment.id },
            data: {
              status: payment_status.UNKNOWN,
              failure_reason: "M-Pesa response was unavailable",
            },
          });
        }
        throw error instanceof ApiError
          ? error
          : new ApiError(502, "M-Pesa STK Push initiation failed");
      }
    }

    await auditLogService.createAuditLog({
      table_name: "payments",
      record_id: payment.id,
      action: "CREATE",
      changed_by,
      session_id,
      old_data: null,
      new_data: payment,
    });

    return mapPayment(payment as PaymentEntity);
  }

  private async initiateMpesaStkPush(
    _payment: { id: number },
    phone: string | undefined,
    amount: { toString: () => string },
  ): Promise<{ merchantRequestId: string; checkoutRequestId: string }> {
    if (!phone) throw new ApiError(400, "M-Pesa phone number is required");

    let normalizedPhone = phone.replace(/\D/g, "");
    if (normalizedPhone.startsWith("0"))
      normalizedPhone = `254${normalizedPhone.slice(1)}`;
    if (!normalizedPhone.startsWith("254") || normalizedPhone.length !== 12) {
      throw new ApiError(400, "Enter a valid Kenyan M-Pesa phone number");
    }

    const environment =
      process.env.MPESA_ENVIRONMENT === "production" ? "production" : "sandbox";
    const baseUrl =
      environment === "production"
        ? "https://api.safaricom.co.ke"
        : "https://sandbox.safaricom.co.ke";

    const auth = Buffer.from(
      `${process.env.MPESA_CONSUMER_KEY}:${process.env.MPESA_CONSUMER_SECRET}`,
    ).toString("base64");

    const tokenResponse = await axios.get(
      `${baseUrl}/oauth/v1/generate?grant_type=client_credentials`,
      {
        headers: { Authorization: `Basic ${auth}` },
        timeout: 10000,
      },
    );
    const accessToken = tokenResponse.data?.access_token as string | undefined;
    if (!accessToken) throw new ApiError(502, "M-Pesa authentication failed");

    const timestamp = new Date()
      .toISOString()
      .replace(/[-T:.Z]/g, "")
      .slice(0, 14);
    const password = Buffer.from(
      `${process.env.MPESA_SHORTCODE}${process.env.MPESA_PASSKEY}${timestamp}`,
    ).toString("base64");

    const stkResponse = await axios.post(
      `${baseUrl}/mpesa/stkpush/v1/processrequest`,
      {
        BusinessShortCode: process.env.MPESA_SHORTCODE,
        Password: password,
        Timestamp: timestamp,
        TransactionType: "CustomerPayBillOnline",
        Amount: (() => {
          try {
            return normalizeKesAmount(amount);
          } catch (error) {
            throw new ApiError(
              400,
              error instanceof MpesaAmountError
                ? error.message
                : "Invalid M-Pesa amount",
            );
          }
        })(),
        PartyA: normalizedPhone,
        PartyB: process.env.MPESA_SHORTCODE,
        PhoneNumber: normalizedPhone,
        CallBackURL: process.env.MPESA_CALLBACK_URL,
        AccountReference: `MARKETHUB-${_payment.id}`,
        TransactionDesc: "MarketHub order payment",
      },
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        timeout: 15000,
      },
    );

    const checkoutRequestId = stkResponse.data?.CheckoutRequestID as
      | string
      | undefined;
    const merchantRequestId = stkResponse.data?.MerchantRequestID as
      | string
      | undefined;
    if (!checkoutRequestId)
      throw new ApiError(502, "M-Pesa did not return a checkout reference");

    return { merchantRequestId: merchantRequestId ?? "", checkoutRequestId };
  }

  async reconcileUnresolvedPayments(limit = 25): Promise<number> {
    const abandonedCutoff = new Date(Date.now() - this.getAbandonedPendingThresholdMs());

    const due = await prisma.payments.findMany({
      where: {
        provider: payment_provider.MPESA,
        reconciliation_attempt_count: { lt: 6 },
        OR: [
          {
            status: { in: [payment_status.PROCESSING, payment_status.UNKNOWN] },
            checkout_request_id: { not: null },
            OR: [
              { next_reconciliation_at: null },
              { next_reconciliation_at: { lte: new Date() } },
            ],
          },
          {
            status: { in: [payment_status.PENDING, payment_status.UNKNOWN] },
            checkout_request_id: null,
            merchant_request_id: null,
            created_at: { lte: abandonedCutoff },
          },
        ],
      },
      orderBy: { created_at: "asc" },
      take: limit,
    });

    for (const payment of due) {
      if (
        (payment.status === payment_status.PENDING || payment.status === payment_status.UNKNOWN) &&
        !payment.checkout_request_id &&
        !payment.merchant_request_id
      ) {
        await this.recoverAbandonedPendingPayment(payment.id);
        continue;
      }
      await this.reconcileMpesaPayment(payment);
    }

    return due.length;
  }

  private async recoverAbandonedPendingPayment(paymentId: number): Promise<void> {
    const recoveryContext = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${paymentId} FOR UPDATE`;

      const current = await tx.payments.findUnique({
        where: { id: paymentId },
        include: { orders: true },
      });

      if (!current) return null;
      if (current.provider !== payment_provider.MPESA) return null;
      if (
        current.status !== payment_status.PENDING &&
        current.status !== payment_status.UNKNOWN
      ) return null;
      if (current.checkout_request_id || current.merchant_request_id) return null;

      const ageMs = Date.now() - current.created_at.getTime();
      if (ageMs < this.getAbandonedPendingThresholdMs()) return null;

      await tx.payments.update({
        where: { id: current.id },
        data: {
          status: payment_status.UNKNOWN,
          last_reconciliation_at: new Date(),
          next_reconciliation_at: new Date(Date.now() + 5 * 60 * 1000),
          reconciliation_reason: "Recovering abandoned M-Pesa initiation",
        },
      });

      return {
        id: current.id,
        orderPhone: current.orders.phone,
        amount: current.amount,
      };
    });

    if (!recoveryContext) return;

    try {
      const mpesaPayment = await this.initiateMpesaStkPush(
        { id: recoveryContext.id },
        recoveryContext.orderPhone ?? undefined,
        recoveryContext.amount,
      );

      await prisma.payments.update({
        where: { id: recoveryContext.id },
        data: {
          status: payment_status.PROCESSING,
          transaction_ref: mpesaPayment.checkoutRequestId,
          merchant_request_id: mpesaPayment.merchantRequestId,
          checkout_request_id: mpesaPayment.checkoutRequestId,
          failure_reason: null,
          reconciliation_reason: "Recovered abandoned pending initiation",
        },
      });
    } catch (error: unknown) {
      if (error instanceof ApiError && error.statusCode === 400) {
        await prisma.payments.update({
          where: { id: recoveryContext.id },
          data: {
            status: payment_status.FAILED,
            failure_reason: error.message,
            reconciliation_attempt_count: { increment: 1 },
            last_reconciliation_at: new Date(),
            next_reconciliation_at: null,
            reconciliation_reason: "Abandoned pending recovery failed due to invalid payment data",
          },
        });
        return;
      }

      await prisma.payments.update({
        where: { id: recoveryContext.id },
        data: {
          status: payment_status.UNKNOWN,
          failure_reason: "M-Pesa response was unavailable",
          reconciliation_attempt_count: { increment: 1 },
          last_reconciliation_at: new Date(),
          next_reconciliation_at: new Date(Date.now() + 5 * 60 * 1000),
          reconciliation_reason: "Abandoned pending recovery attempt was inconclusive",
        },
      });
    }
  }

  private async reconcileMpesaPayment(payment: {
    id: number;
    order_id: number;
    checkout_request_id: string | null;
    transaction_ref: string;
  }): Promise<void> {
    const checkoutRequestId =
      payment.checkout_request_id ?? payment.transaction_ref;
    if (!checkoutRequestId) return;

    const environment =
      process.env.MPESA_ENVIRONMENT === "production" ? "production" : "sandbox";
    const baseUrl =
      environment === "production"
        ? "https://api.safaricom.co.ke"
        : "https://sandbox.safaricom.co.ke";

    try {
      const auth = Buffer.from(
        `${process.env.MPESA_CONSUMER_KEY}:${process.env.MPESA_CONSUMER_SECRET}`,
      ).toString("base64");
      const tokenResponse = await axios.get(
        `${baseUrl}/oauth/v1/generate?grant_type=client_credentials`,
        {
          headers: { Authorization: `Basic ${auth}` },
          timeout: 10000,
        },
      );
      const accessToken = tokenResponse.data?.access_token as
        | string
        | undefined;
      if (!accessToken) return;

      const timestamp = new Date()
        .toISOString()
        .replace(/[-T:.Z]/g, "")
        .slice(0, 14);
      const password = Buffer.from(
        `${process.env.MPESA_SHORTCODE}${process.env.MPESA_PASSKEY}${timestamp}`,
      ).toString("base64");

      const queryResponse = await axios.post(
        `${baseUrl}/mpesa/stkpushquery/v1/query`,
        {
          BusinessShortCode: process.env.MPESA_SHORTCODE,
          Password: password,
          Timestamp: timestamp,
          CheckoutRequestID: checkoutRequestId,
        },
        { headers: { Authorization: `Bearer ${accessToken}` }, timeout: 15000 },
      );

      const resultCode = Number(queryResponse.data?.ResultCode);
      const resultDesc = String(
        queryResponse.data?.ResultDesc ??
          "M-Pesa transaction outcome unavailable",
      );

      const attemptNumber = await prisma.payments.findUnique({
        where: { id: payment.id },
        select: { reconciliation_attempt_count: true },
      });
      const nextAttemptNumber =
        (attemptNumber?.reconciliation_attempt_count ?? 0) + 1;

      await prisma.$transaction(async (tx) => {
        const current = await tx.payments.findUnique({
          where: { id: payment.id },
        });
        if (
          !current ||
          current.status === payment_status.SUCCESS ||
          current.status === payment_status.COMPLETED ||
          current.status === payment_status.REFUNDED
        )
          return;

        const now = new Date();
        const nextDelayMs = Math.min(60_000 * (2 ** Math.max(0, nextAttemptNumber - 1)), 60 * 60 * 1000);
        const nextAttemptAt = nextAttemptNumber >= 6 ? null : new Date(now.getTime() + nextDelayMs);

        if (resultCode === 0) {
          await tx.payments.update({
            where: { id: payment.id },
            data: {
              status: payment_status.UNKNOWN,
              checkout_request_id: checkoutRequestId,
              reconciliation_attempt_count: nextAttemptNumber,
              last_reconciliation_at: now,
              next_reconciliation_at: nextAttemptAt,
              reconciliation_reason:
                "Provider reported success but provider receipt verification is pending",
            },
          });
          await tx.$executeRaw`
            INSERT INTO mpesa_reconciliation_attempts
              (payment_id, checkout_request_id, provider_result_code, provider_result_desc, outcome, attempt_number, next_attempt_at)
            VALUES (${payment.id}, ${checkoutRequestId}, ${resultCode}, ${resultDesc}, ${"INCONCLUSIVE_SUCCESS_RECEIPT_PENDING"}, ${nextAttemptNumber}, ${nextAttemptAt})
          `;
        } else if (resultCode === 1032) {
          await tx.payments.update({
            where: { id: payment.id },
            data: {
              status: payment_status.CANCELLED,
              failure_reason: resultDesc,
              reconciliation_attempt_count: nextAttemptNumber,
              last_reconciliation_at: new Date(),
              next_reconciliation_at: null,
              reconciliation_reason: resultDesc,
            },
          });
          await tx.$executeRaw`
            INSERT INTO mpesa_reconciliation_attempts
              (payment_id, checkout_request_id, provider_result_code, provider_result_desc, outcome, attempt_number, next_attempt_at)
            VALUES (${payment.id}, ${checkoutRequestId}, ${resultCode}, ${resultDesc}, ${"DEFINITIVE_CANCELLED"}, ${nextAttemptNumber}, ${null})
          `;
        } else if (resultCode === 1037) {
          await tx.payments.update({
            where: { id: payment.id },
            data: {
              status: payment_status.UNKNOWN,
              failure_reason: resultDesc,
              reconciliation_attempt_count: nextAttemptNumber,
              last_reconciliation_at: new Date(),
              next_reconciliation_at: nextAttemptAt,
              reconciliation_reason: resultDesc,
            },
          });
          await tx.$executeRaw`
            INSERT INTO mpesa_reconciliation_attempts
              (payment_id, checkout_request_id, provider_result_code, provider_result_desc, outcome, attempt_number, next_attempt_at)
            VALUES (${payment.id}, ${checkoutRequestId}, ${resultCode}, ${resultDesc}, ${"INCONCLUSIVE_TIMEOUT"}, ${nextAttemptNumber}, ${nextAttemptAt})
          `;
        } else if ([2001, 2002, 2006].includes(resultCode)) {
          await tx.payments.update({
            where: { id: payment.id },
            data: {
              status: payment_status.FAILED,
              failure_reason: resultDesc,
              reconciliation_attempt_count: nextAttemptNumber,
              last_reconciliation_at: new Date(),
              next_reconciliation_at: null,
              reconciliation_reason: resultDesc,
            },
          });
          await tx.$executeRaw`
            INSERT INTO mpesa_reconciliation_attempts
              (payment_id, checkout_request_id, provider_result_code, provider_result_desc, outcome, attempt_number, next_attempt_at)
            VALUES (${payment.id}, ${checkoutRequestId}, ${resultCode}, ${resultDesc}, ${"DEFINITIVE_FAILURE"}, ${nextAttemptNumber}, ${null})
          `;
        } else {
          await tx.payments.update({
            where: { id: payment.id },
            data: {
              status: payment_status.UNKNOWN,
              checkout_request_id: checkoutRequestId,
              reconciliation_attempt_count: nextAttemptNumber,
              last_reconciliation_at: new Date(),
              next_reconciliation_at: nextAttemptAt,
              reconciliation_reason: resultDesc,
            },
          });
          await tx.$executeRaw`
            INSERT INTO mpesa_reconciliation_attempts
              (payment_id, checkout_request_id, provider_result_code, provider_result_desc, outcome, attempt_number, next_attempt_at)
            VALUES (${payment.id}, ${checkoutRequestId}, ${resultCode}, ${resultDesc}, ${"INCONCLUSIVE"}, ${nextAttemptNumber}, ${nextAttemptAt})
          `;
        }
      });
    } catch {
      await prisma.payments.update({
        where: { id: payment.id },
        data: {
          status: payment_status.UNKNOWN,
          reconciliation_attempt_count: { increment: 1 },
          last_reconciliation_at: new Date(),
          next_reconciliation_at: new Date(Date.now() + 5 * 60 * 1000),
          reconciliation_reason: "M-Pesa reconciliation unavailable",
        },
      });
    }
  }
  // =====================================================
  async updatePayment(
    id: number,
    data: UpdatePaymentInput,
    changed_by?: number,
    session_id?: string,
  ): Promise<PaymentResponse> {
    const exists = await prisma.payments.findUnique({
      where: { id },
      include: { orders: true },
    });

    if (!exists) {
      throw new ApiError(404, "Payment not found");
    }

    if (data.status && data.status !== "REFUNDED") {
      throw new ApiError(
        400,
        "Only verified provider flows can change M-Pesa payment status",
      );
    }

    if (
      data.status === "REFUNDED" &&
      exists.provider !== payment_provider.MPESA
    ) {
      throw new ApiError(
        400,
        "Refund status is not permitted for this payment provider",
      );
    }

    if (
      data.status === "REFUNDED" &&
      exists.status !== payment_status.SUCCESS &&
      exists.status !== payment_status.COMPLETED
    ) {
      throw new ApiError(409, "Only a successful payment can be refunded");
    }

    if (data.transaction_ref !== undefined) {
      throw new ApiError(
        400,
        "Transaction references cannot be changed through a generic payment update",
      );
    }

    const updated = await prisma.payments.update({
      where: { id },
      data: {
        ...(data.status && { status: data.status as payment_status }),
        ...(data.attempt_count !== undefined && {
          attempt_count: data.attempt_count,
        }),
      },
    });

    await auditLogService.createAuditLog({
      table_name: "payments",
      record_id: id,
      action: "UPDATE",
      changed_by,
      session_id,
      old_data: exists,
      new_data: updated,
    });

    return mapPayment(updated as PaymentEntity);
  }

  private async confirmVerifiedMpesaSuccess(input: {
    paymentId: number;
    checkoutRequestId: string;
    merchantRequestId?: string;
    providerReference: string;
    callbackAmount: number;
    phoneNumber?: string;
    payloadHash: string;
    resultDesc: string;
  }): Promise<void> {
    await prisma.$transaction(async (tx) => {
      const payment = await tx.payments.findUnique({
        where: { id: input.paymentId },
        include: { orders: true },
      });

      if (!payment) throw new ApiError(404, "M-Pesa payment not found");
      if (payment.provider !== payment_provider.MPESA) {
        throw new ApiError(
          409,
          "Verified M-Pesa receipt belongs to a different payment provider",
        );
      }
      if (payment.currency !== "KES") {
        throw new ApiError(400, "M-Pesa payment currency must be KES");
      }
      if (payment.orders.user_id !== payment.customer_id) {
        throw new ApiError(
          409,
          "M-Pesa payment customer does not match the order customer",
        );
      }
      if (
        payment.checkout_request_id !== input.checkoutRequestId &&
        payment.transaction_ref !== input.checkoutRequestId
      ) {
        throw new ApiError(
          409,
          "M-Pesa checkout reference does not belong to this payment",
        );
      }
      if (!input.providerReference) {
        throw new ApiError(
          400,
          "M-Pesa callback is missing the receipt number",
        );
      }
      if (
        !kesAmountsMatch(input.callbackAmount, payment.amount) ||
        !kesAmountsMatch(input.callbackAmount, payment.orders.total)
      ) {
        throw new ApiError(
          400,
          "M-Pesa callback amount does not match the order total",
        );
      }

      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${payment.id} FOR UPDATE`;

      const current = await tx.payments.findUnique({
        where: { id: payment.id },
      });
      if (!current) throw new ApiError(404, "M-Pesa payment not found");
      if (
        current.status === payment_status.SUCCESS ||
        current.status === payment_status.COMPLETED ||
        current.status === payment_status.REFUNDED
      )
        return;

      const existingReceipt = await tx.payments.findFirst({
        where: {
          provider_reference: input.providerReference,
          id: { not: payment.id },
        },
      });
      if (existingReceipt)
        throw new ApiError(409, "M-Pesa receipt has already been processed");

      await tx.payments.update({
        where: { id: payment.id },
        data: {
          status: payment_status.SUCCESS,
          transaction_ref: input.checkoutRequestId,
          checkout_request_id: input.checkoutRequestId,
          merchant_request_id:
            input.merchantRequestId ?? payment.merchant_request_id,
          provider_reference: input.providerReference,
          paid_at: new Date(),
          failure_reason: null,
        },
      });
      await tx.orders.update({
        where: { id: payment.order_id },
        data: { status: "CONFIRMED" },
      });
      await this.recordCallbackEvent(tx, {
        paymentId: payment.id,
        checkoutRequestId: input.checkoutRequestId,
        merchantRequestId: input.merchantRequestId ?? null,
        providerReference: input.providerReference,
        payloadHash: input.payloadHash,
        resultCode: 0,
        resultDesc: input.resultDesc,
        amount: input.callbackAmount,
        phoneNumber: input.phoneNumber ?? null,
        outcome: "PROCESSED_SUCCESS",
      });
    });
  }

  private parseC2bBillReference(value: string): number | null {
    const normalized = value.trim().toUpperCase();
    const prefixed = normalized.match(/^(?:MARKETHUB[-_:]?|ORDER[-_:]?|PAYMENT[-_:]?)(\d+)$/);
    if (prefixed) return Number(prefixed[1]);
    return /^\d+$/.test(normalized) ? Number(normalized) : null;
  }

  private parseC2bTimestamp(value: string): Date | null {
    const match = value.match(/^([0-9]{4})([0-9]{2})([0-9]{2})([0-9]{2})([0-9]{2})([0-9]{2})$/);
    if (!match) return null;

    const [, year, month, day, hour, minute, second] = match;
    const date = new Date(Date.UTC(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hour),
      Number(minute),
      Number(second),
    ));

    if (
      date.getUTCFullYear() !== Number(year) ||
      date.getUTCMonth() !== Number(month) - 1 ||
      date.getUTCDate() !== Number(day) ||
      date.getUTCHours() !== Number(hour) ||
      date.getUTCMinutes() !== Number(minute) ||
      date.getUTCSeconds() !== Number(second)
    ) return null;
    return date;
  }

  private c2bResult(resultCode: number, resultDesc: string) {
    return { ResultCode: resultCode, ResultDesc: resultDesc };
  }

  async handleC2bValidation(callback: unknown): Promise<{ ResultCode: number; ResultDesc: string }> {
    if (process.env.MPESA_C2B_EXTERNAL_VALIDATION_ENABLED !== "true") {
      return this.c2bResult(1, "Rejected - external C2B validation is not enabled");
    }

    const parsed = C2bCallbackSchema.safeParse(callback);
    if (!parsed.success) {
      return this.c2bResult(1, "Rejected - invalid C2B payload");
    }

    const configuredShortCode = process.env.MPESA_SHORTCODE;
    if (!configuredShortCode || parsed.data.BusinessShortCode !== configuredShortCode) {
      return this.c2bResult(1, "Rejected - invalid merchant shortcode");
    }

    const timestamp = this.parseC2bTimestamp(parsed.data.TransTime);
    if (!timestamp) {
      return this.c2bResult(1, "Rejected - invalid transaction timestamp");
    }

    const billReference = parsed.data.BillRefNumber.trim().toUpperCase();
    if (!/^MH[A-Z0-9]{14}$/.test(billReference)) {
      return this.c2bResult(1, "Rejected - invalid bill reference format");
    }

    const payment = await prisma.payments.findFirst({
      where: {
        c2b_payment_reference: billReference,
        provider: payment_provider.MPESA_C2B,
        status: { in: [payment_status.PENDING, payment_status.PROCESSING, payment_status.UNKNOWN] },
      },
      include: { orders: true },
    });
    if (!payment) {
      return this.c2bResult(1, "Rejected - unknown or ineligible bill reference");
    }
    if (
      !kesAmountsMatch(parsed.data.TransAmount, payment.amount) ||
      !kesAmountsMatch(parsed.data.TransAmount, payment.orders.total)
    ) {
      return this.c2bResult(1, "Rejected - amount mismatch");
    }

    return this.c2bResult(0, "Accepted");
  }

  async handleC2bConfirmation(
    callback: unknown,
    rawBody?: string,
  ): Promise<{ ResultCode: number; ResultDesc: string }> {
    const parsed = C2bCallbackSchema.safeParse(callback);
    if (!parsed.success) {
      return this.c2bResult(1, "Rejected - invalid C2B payload");
    }

    const c2b = parsed.data as C2bCallbackInput;
    const payloadHash = createHash("sha256")
      .update(rawBody ?? JSON.stringify(c2b))
      .digest("hex");

    const existingPayload = await this.findCallbackEvent(payloadHash);
    if (existingPayload) {
      if (existingPayload.outcome === "PROCESSED_C2B_SUCCESS") {
        return this.c2bResult(0, "C2B Payment Accepted");
      }
      return this.c2bResult(1, "C2B payment was already quarantined");
    }

    const configuredShortCode = process.env.MPESA_SHORTCODE;
    if (!configuredShortCode || c2b.BusinessShortCode !== configuredShortCode) {
      await this.recordC2bIncident(payloadHash, c2b, null, "SHORTCODE_MISMATCH");
      return this.c2bResult(1, "Rejected - invalid merchant shortcode");
    }

    const timestamp = this.parseC2bTimestamp(c2b.TransTime);
    if (!timestamp) {
      await this.recordC2bIncident(payloadHash, c2b, null, "INVALID_TRANSACTION_TIMESTAMP");
      return this.c2bResult(1, "Rejected - invalid transaction timestamp");
    }

    const billReference = c2b.BillRefNumber.trim().toUpperCase();
    if (!/^MH[A-Z0-9]{14}$/.test(billReference)) {
      await this.recordC2bIncident(payloadHash, c2b, null, "INVALID_BILL_REFERENCE_FORMAT");
      return this.c2bResult(1, "Rejected - invalid bill reference");
    }

    try {
      await prisma.$transaction(async (tx) => {
        const existingReference = await tx.payments.findFirst({
          where: { provider_reference: c2b.TransID },
          include: { orders: true },
        });
        if (existingReference) {
          const conflicting =
            existingReference.c2b_payment_reference !== billReference ||
            !kesAmountsMatch(existingReference.amount, c2b.TransAmount);
          await this.recordC2bTransaction(tx, {
            paymentId: existingReference.id,
            orderId: existingReference.order_id,
            transactionId: c2b.TransID,
            transactionType: "CONFIRMATION",
            transactionTime: timestamp,
            transactionAmount: c2b.TransAmount,
            businessShortcode: c2b.BusinessShortCode,
            billReference: c2b.BillRefNumber,
            phoneNumber: c2b.MSISDN,
            providerResponse: c2b,
            processingStatus: "DUPLICATE",
            reconciliationReason: conflicting ? "Duplicate C2B transaction conflicts" : "Duplicate C2B transaction replay",
          });
          await this.recordCallbackEvent(tx, {
            paymentId: existingReference.id,
            checkoutRequestId: c2b.TransID,
            merchantRequestId: null,
            providerReference: c2b.TransID,
            payloadHash,
            resultCode: 1,
            resultDesc: conflicting ? "Duplicate C2B transaction conflicts" : "Duplicate C2B transaction replay",
            amount: c2b.TransAmount,
            phoneNumber: c2b.MSISDN ?? null,
            outcome: conflicting ? "QUARANTINED_C2B_DUPLICATE_CONFLICT" : "QUARANTINED_C2B_DUPLICATE_REPLAY",
          });
          throw new ApiError(409, "Safaricom C2B transaction ID has already been processed");
        }

        const payment = await tx.payments.findFirst({
          where: {
            c2b_payment_reference: billReference,
            provider: payment_provider.MPESA_C2B,
          },
          include: { orders: true },
        });

        if (!payment) {
          await this.recordC2bTransaction(tx, {
            paymentId: null,
            orderId: null,
            transactionId: c2b.TransID,
            transactionType: "CONFIRMATION",
            transactionTime: timestamp,
            transactionAmount: c2b.TransAmount,
            businessShortcode: c2b.BusinessShortCode,
            billReference: c2b.BillRefNumber,
            phoneNumber: c2b.MSISDN,
            providerResponse: c2b,
            processingStatus: "UNKNOWN_REFERENCE",
            reconciliationReason: "C2B payment could not be matched to an order",
          });
          await this.recordCallbackEvent(tx, {
            paymentId: null,
            checkoutRequestId: c2b.TransID,
            merchantRequestId: null,
            providerReference: c2b.TransID,
            payloadHash,
            resultCode: 1,
            resultDesc: "C2B payment could not be matched",
            amount: c2b.TransAmount,
            phoneNumber: c2b.MSISDN ?? null,
            outcome: "QUARANTINED_UNKNOWN_C2B_BILL_REF",
          });
          throw new ApiError(404, "C2B payment could not be matched to an order");
        }

        if (
          payment.status === payment_status.SUCCESS ||
          payment.status === payment_status.COMPLETED
        ) {
          if (payment.provider_reference === c2b.TransID) return;
          throw new ApiError(409, "Order is already paid with a different provider reference");
        }

        if (
          payment.status !== payment_status.PENDING &&
          payment.status !== payment_status.PROCESSING &&
          payment.status !== payment_status.UNKNOWN
        ) {
          throw new ApiError(409, "C2B payment is not eligible for allocation");
        }
        if (payment.orders.user_id !== payment.customer_id) {
          throw new ApiError(409, "C2B payment customer does not match the order customer");
        }
        if (payment.currency !== "KES") {
          throw new ApiError(400, "C2B payment currency must be KES");
        }
        if (
          !kesAmountsMatch(c2b.TransAmount, payment.amount) ||
          !kesAmountsMatch(c2b.TransAmount, payment.orders.total)
        ) {
          await this.recordC2bTransaction(tx, {
            paymentId: payment.id,
            orderId: payment.order_id,
            transactionId: c2b.TransID,
            transactionType: "CONFIRMATION",
            transactionTime: timestamp,
            transactionAmount: c2b.TransAmount,
            businessShortcode: c2b.BusinessShortCode,
            billReference: c2b.BillRefNumber,
            phoneNumber: c2b.MSISDN,
            providerResponse: c2b,
            processingStatus: "AMOUNT_MISMATCH",
            reconciliationReason: "C2B payment amount does not match the order total",
          });
          await this.recordCallbackEvent(tx, {
            paymentId: payment.id,
            checkoutRequestId: c2b.TransID,
            merchantRequestId: null,
            providerReference: c2b.TransID,
            payloadHash,
            resultCode: 1,
            resultDesc: "C2B payment amount mismatch",
            amount: c2b.TransAmount,
            phoneNumber: c2b.MSISDN ?? null,
            outcome: "QUARANTINED_C2B_AMOUNT_MISMATCH",
          });
          throw new ApiError(400, "C2B payment amount does not match the order total");
        }

        await tx.$queryRaw`SELECT id FROM payments WHERE id = ${payment.id} FOR UPDATE`;

        const current = await tx.payments.findUnique({ where: { id: payment.id } });
        if (!current) throw new ApiError(404, "C2B payment record not found");
        if (
          current.status === payment_status.SUCCESS ||
          current.status === payment_status.COMPLETED
        ) {
          if (current.provider_reference === c2b.TransID) return;
          throw new ApiError(409, "C2B payment has already been confirmed");
        }

        const duplicate = await tx.payments.findFirst({
          where: { provider_reference: c2b.TransID, id: { not: payment.id } },
        });
        if (duplicate) {
          throw new ApiError(409, "Safaricom C2B transaction ID has already been processed");
        }

        await tx.payments.update({
          where: { id: payment.id },
          data: {
            status: payment_status.SUCCESS,
            transaction_ref: c2b.TransID,
            provider_reference: c2b.TransID,
            paid_at: timestamp,
            failure_reason: null,
            reconciliation_reason: null,
          },
        });
        await tx.orders.update({
          where: { id: payment.order_id },
          data: { status: "CONFIRMED" },
        });
        await this.recordC2bTransaction(tx, {
          paymentId: payment.id,
          orderId: payment.order_id,
          transactionId: c2b.TransID,
          transactionType: "CONFIRMATION",
          transactionTime: timestamp,
          transactionAmount: c2b.TransAmount,
          businessShortcode: c2b.BusinessShortCode,
          billReference: c2b.BillRefNumber,
          phoneNumber: c2b.MSISDN,
          providerResponse: c2b,
          processingStatus: "PROCESSED",
        });
        await this.recordCallbackEvent(tx, {
          paymentId: payment.id,
          checkoutRequestId: c2b.TransID,
          merchantRequestId: null,
          providerReference: c2b.TransID,
          payloadHash,
          resultCode: 0,
          resultDesc: "C2B payment confirmed",
          amount: c2b.TransAmount,
          phoneNumber: c2b.MSISDN ?? null,
          outcome: "PROCESSED_C2B_SUCCESS",
        });
      });

      return this.c2bResult(0, "C2B Payment Accepted");
    } catch {
      await this.recordC2bIncident(payloadHash, c2b, null, "C2B_CONFIRMATION_PROCESSING_FAILED");
      return this.c2bResult(1, "C2B payment rejected and quarantined");
    }
  }

  private async recordC2bIncident(
    payloadHash: string,
    c2b: C2bCallbackInput,
    paymentId: number | null,
    outcome: string,
  ): Promise<void> {
    try {
      await prisma.$transaction(async (tx) => {
        await this.recordC2bTransaction(tx, {
          paymentId,
          orderId: null,
          transactionId: c2b.TransID,
          transactionType: "CONFIRMATION",
          transactionTime: this.parseC2bTimestamp(c2b.TransTime),
          transactionAmount: c2b.TransAmount,
          businessShortcode: c2b.BusinessShortCode,
          billReference: c2b.BillRefNumber,
          phoneNumber: c2b.MSISDN,
          providerResponse: c2b,
          processingStatus: "FAILED",
          reconciliationReason: outcome,
        });
        await this.recordCallbackEvent(tx, {
          paymentId,
          checkoutRequestId: c2b.TransID,
          merchantRequestId: null,
          providerReference: c2b.TransID,
          payloadHash,
          resultCode: 1,
          resultDesc: outcome,
          amount: c2b.TransAmount,
          phoneNumber: c2b.MSISDN ?? null,
          outcome,
        });
      });
    } catch {
      console.error("Unable to record C2B callback incident", { outcome, transId: c2b.TransID });
    }
  }

  async handleMpesaCallback(
    callback: unknown,
    rawBody?: string,
  ): Promise<void> {
    const parsed = MpesaCallbackSchema.safeParse(callback);
    if (!parsed.success)
      throw new ApiError(400, "Invalid M-Pesa callback payload");

    const stk = parsed.data.Body.stkCallback;
    const payloadHash = createHash("sha256")
      .update(rawBody ?? JSON.stringify(parsed.data))
      .digest("hex");

    const existingEvent = await this.findCallbackEvent(payloadHash);
    if (existingEvent) return;

    const payment = await prisma.payments.findFirst({
      where: {
        OR: [
          { transaction_ref: stk.CheckoutRequestID },
          { checkout_request_id: stk.CheckoutRequestID },
        ],
      },
      include: { orders: true },
    });
    if (!payment) {
      await this.recordCallbackEvent(prisma, {
        paymentId: null,
        checkoutRequestId: stk.CheckoutRequestID,
        merchantRequestId: stk.MerchantRequestID ?? null,
        payloadHash,
        resultCode: stk.ResultCode,
        resultDesc: stk.ResultDesc,
        outcome: "QUARANTINED_UNKNOWN_CHECKOUT",
      });
      throw new ApiError(404, "M-Pesa payment not found");
    }

    if (
      stk.MerchantRequestID &&
      payment.merchant_request_id &&
      payment.merchant_request_id !== stk.MerchantRequestID
    ) {
      await this.recordCallbackEvent(prisma, {
        paymentId: payment.id,
        checkoutRequestId: stk.CheckoutRequestID,
        merchantRequestId: stk.MerchantRequestID,
        payloadHash,
        resultCode: stk.ResultCode,
        resultDesc: stk.ResultDesc,
        outcome: "CONFLICT_MERCHANT_REQUEST",
      });
      throw new ApiError(
        409,
        "M-Pesa merchant reference conflicts with the payment attempt",
      );
    }

    if (
      payment.status === payment_status.SUCCESS ||
      payment.status === payment_status.COMPLETED ||
      payment.status === payment_status.REFUNDED
    ) {
      if (stk.ResultCode !== 0) {
        await this.recordCallbackEvent(prisma, {
          paymentId: payment.id,
          checkoutRequestId: stk.CheckoutRequestID,
          merchantRequestId: stk.MerchantRequestID ?? null,
          payloadHash,
          resultCode: stk.ResultCode,
          resultDesc: stk.ResultDesc,
          outcome: "IGNORED_SUCCESS_ALREADY_FINAL",
        });
      }
      return;
    }

    if (stk.ResultCode !== 0) {
      await prisma.$transaction(async (tx) => {
        const current = await tx.payments.findUnique({
          where: { id: payment.id },
        });
        if (!current) throw new ApiError(404, "M-Pesa payment not found");
        if (
          current.status === payment_status.SUCCESS ||
          current.status === payment_status.COMPLETED ||
          current.status === payment_status.REFUNDED
        ) {
          await this.recordCallbackEvent(tx, {
            paymentId: payment.id,
            checkoutRequestId: stk.CheckoutRequestID,
            merchantRequestId: stk.MerchantRequestID ?? null,
            payloadHash,
            resultCode: stk.ResultCode,
            resultDesc: stk.ResultDesc,
            outcome: "IGNORED_SUCCESS_ALREADY_FINAL",
          });
          return;
        }

        await tx.payments.update({
          where: { id: payment.id },
          data: {
            status:
              stk.ResultCode === 1032
                ? payment_status.CANCELLED
                : stk.ResultCode === 1037
                  ? payment_status.UNKNOWN
                  : payment_status.FAILED,
            failure_reason: stk.ResultDesc,
          },
        });
        await this.recordCallbackEvent(tx, {
          paymentId: payment.id,
          checkoutRequestId: stk.CheckoutRequestID,
          merchantRequestId: stk.MerchantRequestID ?? null,
          payloadHash,
          resultCode: stk.ResultCode,
          resultDesc: stk.ResultDesc,
          outcome:
            stk.ResultCode === 1032
              ? "PROCESSED_CANCELLED"
              : stk.ResultCode === 1037
                ? "PROCESSED_UNKNOWN"
                : "PROCESSED_FAILED",
        });
      });
      return;
    }

    const items = stk.CallbackMetadata?.Item ?? [];
    const amountItem = items.find((item) => item.Name === "Amount");
    const receiptItem = items.find(
      (item) => item.Name === "MpesaReceiptNumber",
    );
    const phoneItem = items.find((item) => item.Name === "PhoneNumber");
    const callbackAmount = Number(amountItem?.Value);
    const callbackPhone =
      typeof phoneItem?.Value === "string" ||
      typeof phoneItem?.Value === "number"
        ? String(phoneItem.Value).replace(/\D/g, "")
        : undefined;
    if (callbackPhone && !/^2547\d{8}$/.test(callbackPhone)) {
      throw new ApiError(
        400,
        "M-Pesa callback contains an invalid phone number",
      );
    }

    if (
      !kesAmountsMatch(callbackAmount, payment.amount) ||
      !kesAmountsMatch(callbackAmount, payment.orders.total)
    ) {
      await this.recordCallbackEvent(prisma, {
        paymentId: payment.id,
        checkoutRequestId: stk.CheckoutRequestID,
        merchantRequestId: stk.MerchantRequestID ?? null,
        providerReference:
          typeof receiptItem?.Value === "string" ? receiptItem.Value.trim() : null,
        payloadHash,
        resultCode: stk.ResultCode,
        resultDesc: stk.ResultDesc,
        amount: Number.isFinite(callbackAmount) ? callbackAmount : null,
        phoneNumber: callbackPhone,
        outcome: "QUARANTINED_STK_AMOUNT_MISMATCH",
      });
      throw new ApiError(
        400,
        "M-Pesa callback amount does not match the order total",
      );
    }

    const providerReference =
      typeof receiptItem?.Value === "string" ? receiptItem.Value.trim() : "";
    if (!providerReference) {
      throw new ApiError(400, "M-Pesa callback is missing the receipt number");
    }

    await this.confirmVerifiedMpesaSuccess({
      paymentId: payment.id,
      checkoutRequestId: stk.CheckoutRequestID,
      merchantRequestId: stk.MerchantRequestID,
      providerReference,
      callbackAmount,
      phoneNumber: callbackPhone,
      payloadHash,
      resultDesc: stk.ResultDesc,
    });
  }

  async listC2bTransactions(options: { status?: string; page: number; limit: number }) {
    const skip = (options.page - 1) * options.limit;
    const where = options.status
      ? { processing_status: options.status as any }
      : {};

    const [transactions, total] = await Promise.all([
      prisma.c2bTransaction.findMany({
        where,
        orderBy: { created_at: "desc" },
        skip,
        take: options.limit,
        include: { payment: true, order: true },
      }),
      prisma.c2bTransaction.count({ where }),
    ]);

    return {
      data: transactions,
      meta: { total, page: options.page, limit: options.limit, totalPages: Math.ceil(total / options.limit) },
    };
  }

  async manuallyAllocateC2bTransaction(input: {
    transactionId: string;
    orderId: number;
    amount: number;
    evidence: string;
    reason: string;
    changedBy: number;
    sessionId?: string;
  }) {
    if (!input.evidence.trim() || !input.reason.trim()) {
      throw new ApiError(400, "Supporting evidence and reconciliation reason are required");
    }

    await prisma.$transaction(async (tx) => {
      const c2b = await tx.c2bTransaction.findFirst({
        where: { transaction_id: input.transactionId },
        orderBy: { created_at: "asc" },
        include: { payment: true, order: true },
      });
      if (!c2b) throw new ApiError(404, "C2B transaction not found");
      if (
        c2b.processing_status !== c2b_transaction_status.UNKNOWN_REFERENCE &&
        c2b.processing_status !== c2b_transaction_status.AMOUNT_MISMATCH &&
        c2b.processing_status !== c2b_transaction_status.FAILED
      ) {
        throw new ApiError(409, "Only unmatched or failed C2B transactions can be manually reconciled");
      }

      await tx.$queryRaw`SELECT id FROM c2b_transactions WHERE id = ${c2b.id} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${input.orderId} FOR UPDATE`;

      const order = await tx.orders.findUnique({ where: { id: input.orderId } });
      if (!order) throw new ApiError(404, "Order not found");
      let normalizedOrderAmount: number;
      let normalizedC2bAmount: number;
      let normalizedInputAmount: number;
      try {
        normalizedOrderAmount = normalizeKesAmount(order.total);
        normalizedC2bAmount = normalizeKesAmount(c2b.transaction_amount);
        normalizedInputAmount = normalizeKesAmount(input.amount);
      } catch (error) {
        throw new ApiError(
          400,
          error instanceof MpesaAmountError
            ? error.message
            : "Invalid M-Pesa amount",
        );
      }
      if (normalizedOrderAmount !== normalizedInputAmount) {
        throw new ApiError(400, "Transaction amount does not match the order total");
      }

      if (c2b.order_id && c2b.order_id !== input.orderId) {
        throw new ApiError(409, "C2B transaction is already tied to a different order");
      }
      if (normalizedC2bAmount !== normalizedInputAmount) {
        throw new ApiError(400, "Transaction amount does not match the C2B callback amount");
      }

      const finalizedForOrder = await tx.payments.findFirst({
        where: {
          order_id: input.orderId,
          status: {
            in: [
              payment_status.SUCCESS,
              payment_status.COMPLETED,
              payment_status.REFUNDED,
            ],
          },
        },
      });
      if (finalizedForOrder) {
        if (
          finalizedForOrder.provider === payment_provider.MPESA_C2B &&
          finalizedForOrder.provider_reference === input.transactionId
        ) {
          await tx.c2bTransaction.update({
            where: { id: c2b.id },
            data: {
              payment_id: finalizedForOrder.id,
              order_id: finalizedForOrder.order_id,
              processing_status: c2b_transaction_status.PROCESSED,
              reconciliation_reason: input.reason,
            },
          });
          await tx.c2bReconciliationAttempt.create({
            data: {
              c2b_transaction_id: c2b.id,
              payment_id: finalizedForOrder.id,
              order_id: finalizedForOrder.order_id,
              evidence: input.evidence,
              reason: input.reason,
              outcome: "IDEMPOTENT_REPLAY",
              attempted_by: input.changedBy,
            },
          });
          return;
        }
        throw new ApiError(409, "Order already has a finalized payment");
      }

      const duplicate = await tx.payments.findFirst({
        where: { provider_reference: input.transactionId },
      });
      if (duplicate) {
        throw new ApiError(409, "Safaricom transaction ID has already been allocated");
      }

      const payment = await tx.payments.findFirst({
        where: {
          order_id: input.orderId,
          provider: payment_provider.MPESA_C2B,
          status: {
            in: [
              payment_status.PENDING,
              payment_status.PROCESSING,
              payment_status.UNKNOWN,
            ],
          },
        },
        orderBy: { created_at: "desc" },
      });
      if (!payment) throw new ApiError(404, "Eligible C2B payment for this order/reference was not found");

      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${payment.id} FOR UPDATE`;
      const currentPayment = await tx.payments.findUnique({ where: { id: payment.id } });
      if (!currentPayment) throw new ApiError(404, "Eligible C2B payment was not found");

      if (currentPayment.order_id !== input.orderId) {
        throw new ApiError(409, "C2B payment order assignment changed during reconciliation");
      }
      if (currentPayment.provider !== payment_provider.MPESA_C2B) {
        throw new ApiError(409, "C2B payment provider mismatch");
      }
      if (
        c2b.processing_status !== c2b_transaction_status.UNKNOWN_REFERENCE &&
        currentPayment.c2b_payment_reference !== c2b.bill_reference
      ) {
        throw new ApiError(409, "C2B payment reference mismatch");
      }

      if (payment.status === payment_status.SUCCESS || payment.status === payment_status.COMPLETED || payment.status === payment_status.REFUNDED) {
        throw new ApiError(409, "Payment is already final and cannot be manually allocated");
      }

      if (
        currentPayment.status === payment_status.SUCCESS ||
        currentPayment.status === payment_status.COMPLETED ||
        currentPayment.status === payment_status.REFUNDED
      ) {
        throw new ApiError(409, "Payment is already final and cannot be manually allocated");
      }
      if (currentPayment.currency !== "KES") {
        throw new ApiError(400, "C2B payment currency must be KES");
      }
      if (currentPayment.customer_id !== order.user_id) {
        throw new ApiError(409, "C2B payment customer does not match the order customer");
      }
      if (!kesAmountsMatch(currentPayment.amount, normalizedInputAmount)) {
        throw new ApiError(400, "Transaction amount does not match the C2B payment amount");
      }

      const oldTransactionSnapshot = {
        id: c2b.id,
        payment_id: c2b.payment_id,
        order_id: c2b.order_id,
        transaction_id: c2b.transaction_id,
        transaction_type: c2b.transaction_type,
        transaction_time: c2b.transaction_time,
        transaction_amount: c2b.transaction_amount,
        business_shortcode: c2b.business_shortcode,
        bill_reference: c2b.bill_reference,
        phone_number: c2b.phone_number,
        processing_status: c2b.processing_status,
        reconciliation_reason: c2b.reconciliation_reason,
        created_at: c2b.created_at,
      };

      await tx.payments.update({
        where: { id: currentPayment.id },
        data: {
          status: payment_status.SUCCESS,
          transaction_ref: input.transactionId,
          provider_reference: input.transactionId,
          paid_at: new Date(),
          reconciliation_reason: input.reason,
          failure_reason: null,
        },
      });
      await tx.c2bTransaction.update({
        where: { id: c2b.id },
        data: {
          payment_id: currentPayment.id,
          order_id: order.id,
          processing_status: c2b_transaction_status.PROCESSED,
          reconciliation_reason: input.reason,
        },
      });
      await tx.orders.update({ where: { id: order.id }, data: { status: "CONFIRMED" } });
      await tx.c2bReconciliationAttempt.create({
        data: {
          c2b_transaction_id: c2b.id,
          payment_id: currentPayment.id,
          order_id: order.id,
          evidence: `${input.evidence}\n\nOriginal transaction snapshot: ${JSON.stringify(oldTransactionSnapshot)}`,
          reason: input.reason,
          outcome: "PROCESSED",
          attempted_by: input.changedBy,
        },
      });

      await auditLogService.createAuditLog({
        table_name: "c2b_transactions",
        record_id: c2b.id,
        action: "MANUAL_C2B_RECONCILIATION",
        changed_by: input.changedBy,
        session_id: input.sessionId,
        old_data: c2b,
        new_data: { transactionId: input.transactionId, orderId: order.id, amount: input.amount, evidence: input.evidence, reason: input.reason },
      });
    });

    return this.getC2bTransactionById(input.transactionId);
  }

  async getC2bTransactionById(transactionId: string) {
    return prisma.c2bTransaction.findFirst({
      where: { transaction_id: transactionId },
      orderBy: { created_at: "asc" },
      include: {
        payment: true,
        order: true,
        reconciliationAttempts: { orderBy: { created_at: "asc" } },
      },
    });
  }

  async getPaymentStatusForOrder(
    orderId: number,
    userId: number,
  ): Promise<PaymentResponse | null> {
    const order = await prisma.orders.findUnique({ where: { id: orderId } });
    if (!order) throw new ApiError(404, "Order not found");
    if (order.user_id !== userId)
      throw new ApiError(403, "Forbidden: order does not belong to this user");

    const payment = await prisma.payments.findFirst({
      where: { order_id: orderId },
      orderBy: { created_at: "desc" },
    });

    if (
      payment &&
      payment.provider === payment_provider.MPESA &&
      (payment.status === payment_status.PROCESSING ||
        payment.status === payment_status.UNKNOWN)
    ) {
      await this.reconcileMpesaPayment(payment);
      const reconciled = await prisma.payments.findUnique({
        where: { id: payment.id },
      });
      return reconciled ? mapPayment(reconciled as PaymentEntity) : null;
    }

    return payment ? mapPayment(payment as PaymentEntity) : null;
  }

  // =====================================================
  // DELETE PAYMENT
  // =====================================================
  async deletePayment(
    id: number,
    changed_by?: number,
    session_id?: string,
  ): Promise<void> {
    const exists = await prisma.payments.findUnique({
      where: { id },
    });

    if (!exists) {
      throw new ApiError(404, "Payment not found");
    }

    await prisma.payments.delete({
      where: { id },
    });

    await auditLogService.createAuditLog({
      table_name: "payments",
      record_id: id,
      action: "DELETE",
      changed_by,
      session_id,
      old_data: exists,
      new_data: null,
    });
  }

  // =====================================================
  // FAIL PAYMENT
  // =====================================================
  async failPayment(
    id: number,
    changed_by?: number,
    session_id?: string,
  ): Promise<PaymentResponse> {
    const payment = await prisma.payments.findUnique({
      where: { id },
    });

    if (!payment) {
      throw new ApiError(404, "Payment not found");
    }

    if (
      payment.status === payment_status.SUCCESS ||
      payment.status === payment_status.COMPLETED ||
      payment.status === payment_status.REFUNDED
    ) {
      throw new ApiError(409, "A successful payment cannot be downgraded");
    }
    if (payment.status === payment_status.CANCELLED) {
      throw new ApiError(409, "A cancelled payment cannot be changed to FAILED");
    }
    if (payment.status === payment_status.FAILED) {
      return mapPayment(payment as PaymentEntity);
    }
    if (payment.status === payment_status.UNKNOWN) {
      throw new ApiError(409, "UNKNOWN payments must be reconciled before changing status");
    }

    const updated = await prisma.payments.update({
      where: { id },
      data: {
        status: payment_status.FAILED,
      },
    });

    await auditLogService.createAuditLog({
      table_name: "payments",
      record_id: id,
      action: "UPDATE",
      changed_by,
      session_id,
      old_data: payment,
      new_data: updated,
    });

    return mapPayment(updated as PaymentEntity);
  }
}

export const paymentService = new PaymentService();
