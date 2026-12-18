import { Request, Response, NextFunction } from "express";
import { createHmac, timingSafeEqual } from "crypto";
import { paymentService } from "../services";
import { ApiError } from "../utils";
import type { CreatePaymentInput } from "../schemas/payment.schema";

const constantTimeCompare = (left: string, right: string): boolean => {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  if (leftBuffer.length !== rightBuffer.length) return false;
  return timingSafeEqual(leftBuffer, rightBuffer);
};

const normalizeSignature = (signature: string): string => {
  return signature.startsWith("sha256=") ? signature.slice(7) : signature;
};

class PaymentController {
  // =====================================================
  // GET PAYMENT BY ID
  // =====================================================
  async getPaymentById(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Number(req.params.id);

      const payment = await paymentService.getPaymentById(id);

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

      const page = Number(req.query.page) || 1;
      const limit = Number(req.query.limit) || 10;

      const result = await paymentService.getUserPayments(
        user_id,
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
    if (idempotencyKey && (idempotencyKey.length < 16 || idempotencyKey.length > 128)) {
      return next(new ApiError(400, "Idempotency-Key must be between 16 and 128 characters"));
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
      const signatureHeader = String(req.headers["x-mpesa-signature"] ?? "");
      const callbackSecret = process.env.MPESA_CALLBACK_SECRET;
      const configuredToken = process.env.MPESA_CALLBACK_TOKEN;

      if (process.env.MPESA_ENVIRONMENT === "production" && !callbackSecret && !configuredToken) {
        return next(new ApiError(503, "M-Pesa callback authentication is not configured"));
      }

      if (callbackSecret) {
        const rawBody =
          (req as Request & { rawBody?: string }).rawBody ??
          JSON.stringify(req.body ?? {});
        const expectedSignature = createHmac("sha256", callbackSecret)
          .update(rawBody)
          .digest("hex");

        if (
          !signatureHeader ||
          !constantTimeCompare(
            normalizeSignature(signatureHeader),
            expectedSignature,
          )
        ) {
          return next(new ApiError(401, "Invalid M-Pesa callback signature"));
        }
      } else if (configuredToken && signatureHeader !== configuredToken) {
        return next(new ApiError(401, "Unauthorized M-Pesa callback"));
      }

      await paymentService.handleMpesaCallback(req.body);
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
      return next(new ApiError(error.statusCode || 404, error.message));
    }
  }

// =====================================================
// MARK PAYMENT SUCCESS
// =====================================================
async markPaymentSuccess(req: Request, res: Response, next: NextFunction) {
  try {
    const id = Number(req.params.id);
    const { transaction_ref } = req.body;

    const payment = await paymentService.markPaymentSuccess(
      id,
      transaction_ref,
      (req as any).user?.id
    );

    return res.status(200).json({
      success: true,
      message: "Payment marked as successful",
      data: payment,
    });
  } catch (error: any) {
    return next(
      new ApiError(error.statusCode || 500, error.message)
    );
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