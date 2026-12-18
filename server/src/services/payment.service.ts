import { prisma, ApiError } from "../utils";
import {
  PaymentResponse,
  CreatePaymentInput,
  UpdatePaymentInput,
} from "../schemas";

import { PaymentEntity, mapPayment } from "../mappers";
import { payment_provider, payment_status } from "@prisma/client";

import { auditLogService } from "./auditLog.service";
import { randomUUID } from "crypto";
import axios from "axios";

class PaymentService {
  // =====================================================
  // GET PAYMENT BY ID
  // =====================================================
  async getPaymentById(id: number): Promise<PaymentResponse> {
    const payment = await prisma.payments.findUnique({
      where: { id },
    });

    if (!payment) {
      throw new ApiError(404, "Payment not found");
    }

    return mapPayment(payment as PaymentEntity);
  }

  // =====================================================
  // GET USER PAYMENTS (PAGINATED)
  // =====================================================
  async getUserPayments(
    user_id: number,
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
    const order = await prisma.orders.findUnique({ where: { id: order_id } });

    if (!order) throw new ApiError(404, "Order not found");
    if (order.user_id !== data.user_id) throw new ApiError(403, "Forbidden: order does not belong to this user");
    if (order.status === "CANCELLED") throw new ApiError(409, "Cannot pay for a cancelled order");

    if (data.idempotency_key) {
      const existingByKey = await prisma.payments.findFirst({
        where: { customer_id: data.user_id, idempotency_key: data.idempotency_key },
      });
      if (existingByKey) return mapPayment(existingByKey as PaymentEntity);
    }

    const existingCompleted = await prisma.payments.findFirst({
      where: { order_id, status: { in: [payment_status.SUCCESS, payment_status.COMPLETED] } },
    });
    if (existingCompleted) throw new ApiError(409, "This order has already been paid");

    const existingPending = await prisma.payments.findFirst({
      where: {
        order_id,
        provider: data.provider as payment_provider,
        status: { in: [payment_status.PENDING, payment_status.PROCESSING] },
      },
      orderBy: { created_at: "desc" },
    });
    if (existingPending) return mapPayment(existingPending as PaymentEntity);

    if (data.provider === "MPESA") {
      const required = ["MPESA_CONSUMER_KEY", "MPESA_CONSUMER_SECRET", "MPESA_SHORTCODE", "MPESA_PASSKEY", "MPESA_CALLBACK_URL"];
      const missing = required.filter((name) => !process.env[name]);
      if (missing.length > 0) {
        throw new ApiError(503, `M-Pesa is not configured. Missing: ${missing.join(", ")}`);
      }
    } else {
      throw new ApiError(503, `${data.provider} is not configured for live payments`);
    }

    const payment = await prisma.payments.create({
      data: {
        order_id,
        amount: order.total,
        customer_id: data.user_id,
        idempotency_key: data.idempotency_key ?? null,
        provider: data.provider as payment_provider,
        transaction_ref: randomUUID(),
        status: payment_status.PENDING,
        attempt_count: 1,
      },
    });

    if (data.provider === "MPESA") {
      try {
        const mpesaPayment = await this.initiateMpesaStkPush(payment, data.phone, order.total);
        await prisma.payments.update({
          where: { id: payment.id },
          data: {
            status: payment_status.PROCESSING,
            transaction_ref: mpesaPayment.checkoutRequestId,
          },
        });
        payment.transaction_ref = mpesaPayment.checkoutRequestId;
        payment.status = payment_status.PROCESSING;
      } catch (error: unknown) {
        await prisma.payments.update({
          where: { id: payment.id },
          data: { status: payment_status.FAILED },
        });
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
  ): Promise<{ checkoutRequestId: string }> {
    if (!phone) throw new ApiError(400, "M-Pesa phone number is required");

    let normalizedPhone = phone.replace(/\D/g, "");
    if (normalizedPhone.startsWith("0")) normalizedPhone = `254${normalizedPhone.slice(1)}`;
    if (!normalizedPhone.startsWith("254") || normalizedPhone.length !== 12) {
      throw new ApiError(400, "Enter a valid Kenyan M-Pesa phone number");
    }

    const environment = process.env.MPESA_ENVIRONMENT === "production" ? "production" : "sandbox";
    const baseUrl = environment === "production"
      ? "https://api.safaricom.co.ke"
      : "https://sandbox.safaricom.co.ke";

    const auth = Buffer.from(
      `${process.env.MPESA_CONSUMER_KEY}:${process.env.MPESA_CONSUMER_SECRET}`,
    ).toString("base64");

    const tokenResponse = await axios.get(`${baseUrl}/oauth/v1/generate?grant_type=client_credentials`, {
      headers: { Authorization: `Basic ${auth}` },
      timeout: 10000,
    });
    const accessToken = tokenResponse.data?.access_token as string | undefined;
    if (!accessToken) throw new ApiError(502, "M-Pesa authentication failed");

    const timestamp = new Date().toISOString().replace(/[-T:.Z]/g, "").slice(0, 14);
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
        Amount: Math.round(Number(amount.toString())),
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

    const checkoutRequestId = stkResponse.data?.CheckoutRequestID as string | undefined;
    if (!checkoutRequestId) throw new ApiError(502, "M-Pesa did not return a checkout reference");

    return { checkoutRequestId };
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
    });

    if (!exists) {
      throw new ApiError(404, "Payment not found");
    }

    const updated = await prisma.payments.update({
      where: { id },
      data: {
        ...(data.status && { status: data.status as payment_status }),
        ...(data.transaction_ref !== undefined && {
          transaction_ref: data.transaction_ref,
        }),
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

  async handleMpesaCallback(callback: unknown): Promise<void> {
    const body = callback as {
      Body?: {
        stkCallback?: {
          CheckoutRequestID?: string;
          ResultCode?: number;
          ResultDesc?: string;
          CallbackMetadata?: { Item?: Array<{ Name?: string; Value?: unknown }> };
        };
      };
    };
    const stk = body.Body?.stkCallback;
    if (!stk?.CheckoutRequestID) throw new ApiError(400, "Invalid M-Pesa callback");

    const payment = await prisma.payments.findFirst({
      where: { transaction_ref: stk.CheckoutRequestID },
      include: { orders: true },
    });
    if (!payment) throw new ApiError(404, "M-Pesa payment not found");
    if (payment.status === payment_status.COMPLETED) return;

    if (stk.ResultCode !== 0) {
      await prisma.payments.update({
        where: { id: payment.id },
        data: { status: payment_status.FAILED },
      });
      return;
    }

    const items = stk.CallbackMetadata?.Item ?? [];
    const amountItem = items.find((item) => item.Name === "Amount");
    const receiptItem = items.find((item) => item.Name === "MpesaReceiptNumber");
    const callbackAmount = Number(amountItem?.Value);

    if (!Number.isFinite(callbackAmount) || callbackAmount !== Number(payment.orders.total.toString())) {
      throw new ApiError(400, "M-Pesa callback amount does not match the order total");
    }

    await prisma.$transaction(async (tx) => {
      const current = await tx.payments.findUnique({ where: { id: payment.id } });
      if (!current || current.status === payment_status.COMPLETED) return;

      await tx.payments.update({
        where: { id: payment.id },
        data: {
          status: payment_status.COMPLETED,
          transaction_ref: typeof receiptItem?.Value === "string" ? receiptItem.Value : stk.CheckoutRequestID,
        },
      });
      await tx.orders.update({
        where: { id: payment.order_id },
        data: { status: "CONFIRMED" },
      });
    });
  }

  async getPaymentStatusForOrder(orderId: number, userId: number): Promise<PaymentResponse | null> {
    const order = await prisma.orders.findUnique({ where: { id: orderId } });
    if (!order) throw new ApiError(404, "Order not found");
    if (order.user_id !== userId) throw new ApiError(403, "Forbidden: order does not belong to this user");

    const payment = await prisma.payments.findFirst({
      where: { order_id: orderId },
      orderBy: { created_at: "desc" },
    });

    return payment ? mapPayment(payment as PaymentEntity) : null;
  }

  // =====================================================
  // MARK PAYMENT SUCCESS
  // =====================================================
  async markPaymentSuccess(
  id: number,
  transaction_ref?: string,
  changed_by?: number,
): Promise<PaymentResponse> {
  const payment = await prisma.payments.findUnique({
    where: { id },
    include: { orders: true },
  });

  if (!payment) {
    throw new ApiError(404, "Payment not found");
  }

  const updated = await prisma.$transaction(async (tx) => {
    const current = await tx.payments.findUnique({ where: { id } });
    if (!current) throw new ApiError(404, "Payment not found");
    if (current.status === payment_status.COMPLETED) return current;

    const successfulPayment = await tx.payments.update({
      where: { id },
      data: {
        status: payment_status.COMPLETED,
        ...(transaction_ref ? { transaction_ref } : {}),
      },
    });

    await tx.orders.update({
      where: { id: payment.order_id },
      data: { status: "CONFIRMED" },
    });

    return successfulPayment;
  });

  await auditLogService.createAuditLog({
    table_name: "payments",
    record_id: id,
    action: "UPDATE",
    changed_by,
    old_data: payment,
    new_data: updated,
  });

  return mapPayment(updated as PaymentEntity);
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
