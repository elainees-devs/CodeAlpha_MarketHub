import { Request, Response, NextFunction } from "express";
import { paymentService } from "../services";
import { ApiError } from "../utils";
import type { CreatePaymentInput } from "../schemas/payment.schema";

class PaymentController {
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
      return next(new ApiError(error.statusCode || 500, error.message));
    }
  }

  async getUserPayments(req: Request, res: Response, next: NextFunction) {
    try {
      const user_id = Number(req.params.user_id);
      const actor = (req as any).user;
      const roleNames = (actor?.roles ?? []).map((role: any) => role.name);

      const page = Number(req.query.page) || 1;
      const limit = Number(req.query.limit) || 10;

      const result = await paymentService.getUserPayments(
        user_id,
        { id: actor?.id, roles: roleNames },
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
      return next(new ApiError(error.statusCode || 500, error.message));
    }
  }

  async createPayment(req: Request, res: Response, next: NextFunction) {
    try {
      const order_id = Number(req.params.order_id);
      const { provider, phone } = req.body;
      const user_id = (req as any).user?.id;

      if (!order_id || !provider || !user_id) {
        return next(new ApiError(400, "order_id, provider, and user_id are required"));
      }

      const idempotencyKey = req.get("Idempotency-Key")?.trim();
      if (!idempotencyKey) {
        return next(new ApiError(400, "Idempotency-Key is required"));
      }
      if (idempotencyKey.length < 16 || idempotencyKey.length > 128 || !/^[-A-Za-z0-9_]+$/.test(idempotencyKey)) {
        return next(new ApiError(400, "Idempotency-Key must contain 16-128 alphanumeric characters, hyphen or underscore"));
      }

      const payment = await paymentService.createPayment(
        order_id,
        { provider, phone, idempotency_key: idempotencyKey, user_id, order_id } as CreatePaymentInput & { user_id: number },
        user_id,
        (req as any).session_id
      );

      return res.status(201).json({ success: true, data: payment });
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
      return next(new ApiError(error.statusCode || 500, error.message));
    }
  }

  async collectCodPayment(req: Request, res: Response, next: NextFunction) {
    try {
      const orderId = Number(req.params.order_id);
      const actor = (req as any).user;
      if (!actor?.id) return next(new ApiError(401, "Unauthorized"));
      if (!Number.isInteger(orderId) || orderId <= 0) return next(new ApiError(400, "Invalid order id"));

      const payment = await paymentService.collectCodPayment(
        orderId,
        actor.id,
        (req as any).session_id
      );

      return res.status(200).json({
        success: true,
        message: "COD payment collected successfully",
        data: payment,
      });
    } catch (error: any) {
      return next(new ApiError(error.statusCode || 400, error.message));
    }
  }

  async updatePayment(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Number(req.params.id);
      const { status, transaction_ref, attempt_count } = req.body;

      if (!status && !transaction_ref && attempt_count === undefined) {
        return next(new ApiError(400, "At least one field (status, transaction_ref, attempt_count) is required"));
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
      return next(new ApiError(error.statusCode || 404, error.message));
    }
  }

  async deletePayment(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Number(req.params.id);
      await paymentService.deletePayment(id, (req as any).user?.id, (req as any).session_id);
      return res.status(200).json({ success: true, message: "Payment deleted successfully" });
    } catch (error: any) {
      return next(new ApiError(error.statusCode || 404, error.message));
    }
  }

  async failPayment(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Number(req.params.id);
      const payment = await paymentService.failPayment(id, (req as any).user?.id, (req as any).session_id);
      return res.status(200).json({ success: true, message: "Payment marked as failed", data: payment });
    } catch (error: any) {
      return next(new ApiError(error.statusCode || 404, error.message));
    }
  }
}

export const paymentController = new PaymentController();
