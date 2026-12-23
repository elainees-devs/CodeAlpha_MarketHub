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
} from "../schemas";

import { PaymentEntity, mapPayment } from "../mappers";
import { payment_provider, payment_status } from "@prisma/client";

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
  // CREATE PAYMENT (M-Pesa STK Push only)
  // =====================================================
  async createPayment(
    order_id: number,
    data: CreatePaymentInput & { user_id: number },
    changed_by?: number,
    session_id?: string,
  ): Promise<PaymentResponse> {
    if (!data.idempotency_key) throw new ApiError(400, "Idempotency-Key is required");
    if (data.idempotency_key.length < 16 || data.idempotency_key.length > 128 || !/^[-A-Za-z0-9_]+$/.test(data.idempotency_key)) {
      throw new ApiError(400, "Idempotency-Key format is invalid");
    }
    if (data.provider !== "MPESA") {
      throw new ApiError(400, "Only M-Pesa STK Push can be initiated online");
    }

    const required = ["MPESA_CONSUMER_KEY", "MPESA_CONSUMER_SECRET", "MPESA_SHORTCODE", "MPESA_PASSKEY", "MPESA_CALLBACK_URL"];
    const missing = required.filter((name) => !process.env[name]);
    if (missing.length > 0) throw new ApiError(503, `M-Pesa is not configured. Missing: ${missing.join(", ")}`);

    const initiated = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${order_id}::integer)`;

      const order = await tx.orders.findUnique({ where: { id: order_id } });
      if (!order) throw new ApiError(404, "Order not found");

      let normalizedOrderAmount: number;
      try {
        normalizedOrderAmount = normalizeKesAmount(order.total);
      } catch (error) {
        throw new ApiError(400, error instanceof MpesaAmountError ? `Invalid M-Pesa order amount: ${error.message}` : "Invalid M-Pesa order amount");
      }

      if (order.user_id !== data.user_id) throw new ApiError(403, "Forbidden: order does not belong to this user");
      if (order.status === "CANCELLED") throw new ApiError(409, "Cannot pay for a cancelled order");

      const existingByKey = await tx.payments.findFirst({
        where: { customer_id: data.user_id, idempotency_key: data.idempotency_key },
      });
      if (existingByKey) {
        if (
          existingByKey.order_id !== order_id ||
          existingByKey.provider !== payment_provider.MPESA ||
          !kesAmountsMatch(existingByKey.amount, normalizedOrderAmount) ||
          existingByKey.currency !== "KES"
        ) {
          throw new ApiError(409, "Idempotency-Key was already used for different payment details");
        }
        return { payment: existingByKey, initiate: false };
      }

      const existingCompleted = await tx.payments.findFirst({
        where: { order_id, status: { in: [payment_status.SUCCESS, payment_status.COMPLETED] } },
      });
      if (existingCompleted) throw new ApiError(409, "This order has already been paid");

      const unresolved = await tx.payments.findFirst({
        where: {
          order_id,
          provider: payment_provider.MPESA,
          status: { in: [payment_status.PENDING, payment_status.PROCESSING, payment_status.UNKNOWN] },
        },
        orderBy: { created_at: "desc" },
      });
      if (unresolved) {
        if (unresolved.status === payment_status.UNKNOWN) {
          throw new ApiError(409, "This payment remains UNKNOWN; reconciliation must complete before another charge attempt");
        }
        throw new ApiError(409, "This order already has an unresolved M-Pesa payment attempt");
      }

      const latestAttempt = await tx.payments.findFirst({
        where: { order_id, provider: payment_provider.MPESA },
        orderBy: { created_at: "desc" },
        select: { attempt_count: true },
      });

      const payment = await tx.payments.create({
        data: {
          order_id,
          amount: order.total,
          currency: "KES",
          customer_id: data.user_id,
          idempotency_key: data.idempotency_key,
          provider: payment_provider.MPESA,
          transaction_ref: randomUUID(),
          status: payment_status.PENDING,
          attempt_count: latestAttempt ? latestAttempt.attempt_count + 1 : 1,
        },
      });

      return { payment, initiate: true };
    });

    if (!initiated.initiate) return mapPayment(initiated.payment as PaymentEntity);

    const payment = initiated.payment;
    try {
      const mpesaPayment = await this.initiateMpesaStkPush(payment, data.phone, payment.amount);
      await prisma.payments.update({
        where: { id: payment.id },
        data: {
          status: payment_status.PROCESSING,
          transaction_ref: mpesaPayment.checkoutRequestId,
          merchant_request_id: mpesaPayment.merchantRequestId,
          checkout_request_id: mpesaPayment.checkoutRequestId,
        },
      });
      (payment as any).transaction_ref = mpesaPayment.checkoutRequestId;
      (payment as any).status = payment_status.PROCESSING;
    } catch (error: unknown) {
      if (error instanceof ApiError && error.statusCode === 400) {
        await prisma.payments.update({
          where: { id: payment.id },
          data: { status: payment_status.FAILED, failure_reason: error.message },
        });
      } else {
        await prisma.payments.update({
          where: { id: payment.id },
          data: { status: payment_status.UNKNOWN, failure_reason: "M-Pesa response was unavailable" },
        });
      }
      throw error instanceof ApiError ? error : new ApiError(502, "M-Pesa STK Push initiation failed");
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
    if (!/^2547\d{8}$/.test(normalizedPhone)) {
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
      throw new ApiError(400, "Only verified provider flows or authorized COD collection can change payment status");
    }

    if (data.status === "REFUNDED" && exists.provider !== payment_provider.MPESA) {
      throw new ApiError(400, "Refund status is only permitted for M-Pesa payments");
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

  async collectCodPayment(
    orderId: number,
    changed_by: number,
    session_id?: string,
  ): Promise<PaymentResponse> {
    return prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${orderId}::integer)`;

      const order = await tx.orders.findUnique({ where: { id: orderId } });
      if (!order) throw new ApiError(404, "Order not found");

      const payment = await tx.payments.findFirst({
        where: { order_id: orderId, provider: payment_provider.COD },
        orderBy: { created_at: "desc" },
      });
      if (!payment) throw new ApiError(404, "COD payment not found for this order");
      if (payment.provider !== payment_provider.COD) {
        throw new ApiError(400, "Only COD payments can be collected manually");
      }
      if (payment.status === payment_status.SUCCESS || payment.status === payment_status.COMPLETED) {
        return mapPayment(payment as PaymentEntity);
      }
      if (payment.status === payment_status.REFUNDED || payment.status === payment_status.CANCELLED) {
        throw new ApiError(409, "This COD payment cannot be collected");
      }

      const now = new Date();
      const updated = await tx.payments.update({
        where: { id: payment.id },
        data: {
          status: payment_status.SUCCESS,
          paid_at: now,
          cod_collected_by: changed_by,
          cod_collected_at: now,
          transaction_ref: payment.transaction_ref || `COD-COLLECTED-${orderId}-${payment.id}`,
          failure_reason: null,
        },
      });

      if (order.status !== "CANCELLED" && order.status !== "DELIVERED") {
        await tx.orders.update({ where: { id: orderId }, data: { status: "CONFIRMED" } });
      }

      await auditLogService.createAuditLog({
        table_name: "payments",
        record_id: updated.id,
        action: "COD_COLLECTED",
        changed_by,
        session_id,
        old_data: { ...payment },
        new_data: { ...updated, cod_collected_by: changed_by, cod_collected_at: now.toISOString() },
      });

      return mapPayment(updated as PaymentEntity);
    });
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
