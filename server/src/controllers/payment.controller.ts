import { Request, Response, NextFunction } from "express";
import { c2bRegistrationService, paymentService } from "../services";
import { ApiError } from "../utils";
import type { CreatePaymentInput } from "../schemas/payment.schema";

class PaymentController {
  // =====================================================
  // GET PAYMENT BY ID
  // =====================================================
  async getPaymentById(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Number(req.params.id);
      const actor = (req as any).user;
      const roleNames = (actor?.roles ?? []).map((role: any) => role.name);

      const payment = await paymentService.getPaymentById(id, {
        id: actor?.id,
        roles: roleNames,
      });

      return res.status(200).json({
        success: true,
        message: "Payment retrieved successfully",
        data: payment,
      });
    } catch (error: any) {
      return next(new ApiError(404, error.message));
    }
  }

  // =====================================================
  // GET USER PAYMENTS (PAGINATED)
  // =====================================================
  async getUserPayments(req: Request, res: Response, next: NextFunction) {
    try {
      const user_id = Number(req.params.user_id);
      const actor = (req as any).user;
      const roleNames = (actor?.roles ?? []).map((role: any) => role.name);

      const page = Number(req.query.page) || 1;
      const limit = Number(req.query.limit) || 10;

      const result = await paymentService.getUserPayments(
        user_id,
        {
          id: actor?.id,
          roles: roleNames,
        },
        page,
        limit
      );

      return res.status(200).json({
        success: true,
        message: "User payments retrieved successfully",
        data: result.data,
        meta: result.meta,
      });
    } catch (error: any) {
      return next(new ApiError(500, error.message));
    }
  }

  // =====================================================
  // CREATE PAYMENT
  // =====================================================
  async createPayment(req: Request, res: Response, next: NextFunction) {
  try {
    const order_id = Number(req.params.order_id);
    const { provider, phone } = req.body;
    const user_id = (req as any).user?.id;

    if (!order_id || !provider || !user_id) {
      return next(
        new ApiError(400, "order_id, provider, and user_id are required")
      );
    }

    const idempotencyKey = req.get("Idempotency-Key")?.trim();
    if (!idempotencyKey) {
      return next(new ApiError(400, "Idempotency-Key is required"));
    }
    if (
      idempotencyKey.length < 16 ||
      idempotencyKey.length > 128 ||
      !/^[-A-Za-z0-9_]+$/.test(idempotencyKey)
    ) {
      return next(new ApiError(400, "Idempotency-Key must contain 16-128 alphanumeric characters, hyphen or underscore"));
    }

    const payment = await paymentService.createPayment(
      order_id,
      { provider, phone, idempotency_key: idempotencyKey, user_id, order_id } as CreatePaymentInput & { user_id: number },
      user_id,
      (req as any).session_id
    );

    return res.status(201).json({
      success: true,
      data: payment,
    });
  } catch (error: any) {
    return next(new ApiError(error.statusCode || 400, error.message));
  }
}

  async handleMpesaCallback(req: Request, res: Response, next: NextFunction) {
    try {
      const rawBody = (req as Request & { rawBody?: string }).rawBody;
      await paymentService.handleMpesaCallback(req.body, rawBody);
      return res.status(200).json({ success: true, message: "M-Pesa callback processed" });
    } catch (error: any) {
      return next(new ApiError(error.statusCode || 400, error.message));
    }
  }

  async registerC2bUrls(req: Request, res: Response, next: NextFunction) {
    try {
      const changedBy = (req as any).user?.id;
      const sessionId = (req as any).session_id;
      const result = await c2bRegistrationService.registerUrls(changedBy, sessionId);

      return res.status(200).json({
        success: true,
        message: "M-Pesa C2B URLs registered successfully",
        data: result,
      });
    } catch (error: any) {
      return next(new ApiError(error.statusCode || 502, error.message));
    }
  }

  async handleC2bValidation(req: Request, res: Response, _next: NextFunction) {
    const result = await paymentService.handleC2bValidation(req.body);
    return res.status(200).json(result);
  }

  async listC2bTransactions(req: Request, res: Response, next: NextFunction) {
    try {
      const page = Number(req.query.page) || 1;
      const limit = Number(req.query.limit) || 20;
      const status = typeof req.query.status === "string" ? req.query.status : undefined;
      const result = await paymentService.listC2bTransactions({ status, page, limit });
      return res.status(200).json({ success: true, data: result.data, meta: result.meta });
    } catch (error: any) {
      return next(new ApiError(error.statusCode || 500, error.message));
    }
  }

  async manuallyAllocateC2bTransaction(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await paymentService.manuallyAllocateC2bTransaction({
        transactionId: String(req.params.transactionId),
        orderId: Number(req.body.order_id),
        amount: Number(req.body.amount),
        evidence: String(req.body.evidence ?? ""),
        reason: String(req.body.reason ?? ""),
        changedBy: (req as any).user.id,
        sessionId: (req as any).session_id,
      });
      return res.status(200).json({ success: true, message: "C2B transaction reconciled successfully", data: result });
    } catch (error: any) {
      return next(new ApiError(error.statusCode || 400, error.message));
    }
  }

  async handleC2bConfirmation(req: Request, res: Response, _next: NextFunction) {
    const rawBody = (req as Request & { rawBody?: string }).rawBody;
    const result = await paymentService.handleC2bConfirmation(req.body, rawBody);
    return res.status(200).json(result);
  }

  async getPaymentStatusForOrder(req: Request, res: Response, next: NextFunction) {
    try {
      const orderId = Number(req.params.order_id);
      const userId = (req as any).user?.id;
      const payment = await paymentService.getPaymentStatusForOrder(orderId, userId);

      return res.status(200).json({
        success: true,
        message: "Payment status retrieved successfully",
        data: payment,
      });
    } catch (error: any) {
      return next(new ApiError(error.statusCode || 404, error.message));
    }
  }

  // =====================================================
  // UPDATE PAYMENT
  // =====================================================
  async updatePayment(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Number(req.params.id);
      const { status, transaction_ref, attempt_count } = req.body;

      if (!status && !transaction_ref && attempt_count === undefined) {
        return next(
          new ApiError(
            400,
            "At least one field (status, transaction_ref, attempt_count) is required"
          )
        );
      }

      const payment = await paymentService.updatePayment(
        id,
        { status, transaction_ref, attempt_count },
        (req as any).user?.id,
        (req as any).session_id
      );

      return res.status(200).json({
        success: true,
        message: "Payment updated successfully",
        data: payment,
      });
    } catch (error: any) {
      return next(new ApiError(404, error.message));
    }
  }

  // =====================================================
  // DELETE PAYMENT
  // =====================================================
  async deletePayment(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Number(req.params.id);

      await paymentService.deletePayment(
        id,
        (req as any).user?.id,
        (req as any).session_id
      );

      return res.status(200).json({
        success: true,
        message: "Payment deleted successfully",
      });
    } catch (error: any) {
      return next(new ApiError(404, error.message));
    }
  }

  // =====================================================
  // FAIL PAYMENT
  // =====================================================
  async failPayment(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Number(req.params.id);

      const payment = await paymentService.failPayment(
        id,
        (req as any).user?.id,
        (req as any).session_id
      );

      return res.status(200).json({
        success: true,
        message: "Payment marked as failed",
        data: payment,
      });
    } catch (error: any) {
      return next(new ApiError(404, error.message));
    }
  }
}

export const paymentController = new PaymentController();