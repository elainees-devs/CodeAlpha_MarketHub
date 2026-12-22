import { Router, Response, NextFunction } from "express";
import { paymentController } from "../controllers";
import type { AuthRequest } from "../middlewares/auth.middleware";
import { validate, authenticateMiddleware, requirePermission, requireRole, callbackLimiter, authenticateCallback } from "../middlewares";
import { ApiError, prisma } from "../utils";
import {
  CreatePaymentSchema,
  UpdatePaymentSchema,
  ManualC2bReconciliationSchema,
} from "../schemas/payment.schema";

const router = Router();

const hasPaymentReadBypassRole = (req: AuthRequest) => {
  const roles = (req.user?.roles ?? []).map((role) => role.name);
  return roles.includes("ADMIN") || roles.includes("STAFF");
};

const requirePaymentReadOwnership = async (req: AuthRequest, _res: Response, next: NextFunction) => {
  try {
    const userId = req.user?.id;
    if (!userId) return next(new ApiError(401, "Unauthorized"));

    if (hasPaymentReadBypassRole(req)) return next();

    if (req.params.user_id !== undefined) {
      const targetUserId = Number(req.params.user_id);
      if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
        return next(new ApiError(400, "Invalid user id"));
      }
      if (targetUserId !== userId) {
        return next(new ApiError(403, "Forbidden"));
      }
      return next();
    }

    if (req.params.id !== undefined) {
      const paymentId = Number(req.params.id);
      if (!Number.isInteger(paymentId) || paymentId <= 0) {
        return next(new ApiError(400, "Invalid payment id"));
      }

      const ownedPayment = await prisma.payments.findFirst({
        where: {
          id: paymentId,
          orders: { user_id: userId },
        },
        select: { id: true },
      });

      if (!ownedPayment) {
        return next(new ApiError(403, "Forbidden"));
      }
    }

    return next();
  } catch (error) {
    return next(error);
  }
};

router.post(
  "/callback/mpesa",
  authenticateCallback,
  callbackLimiter,
  (req, res, next) => paymentController.handleMpesaCallback(req, res, next)
);

router.post(
  "/callback/mpesa/c2b/validation",
  authenticateCallback,
  callbackLimiter,
  (req, res, next) => paymentController.handleC2bValidation(req, res, next)
);

router.post(
  "/callback/mpesa/c2b/confirmation",
  authenticateCallback,
  callbackLimiter,
  (req, res, next) => paymentController.handleC2bConfirmation(req, res, next)
);

router.get(
  "/c2b/transactions",
  authenticateMiddleware,
  requirePermission(["VIEW_PAYMENTS"]),
  (req, res, next) => paymentController.listC2bTransactions(req, res, next)
);

router.post(
  "/c2b/transactions/:transactionId/reconcile",
  authenticateMiddleware,
  requirePermission(["PROCESS_PAYMENT"]),
  validate(ManualC2bReconciliationSchema),
  (req, res, next) => paymentController.manuallyAllocateC2bTransaction(req, res, next)
);

router.post(
  "/c2b/register-url",
  authenticateMiddleware,
  requireRole(["ADMIN"]),
  (req, res, next) => paymentController.registerC2bUrls(req, res, next)
);

// =====================================================
// GET PAYMENT BY ID (ADMIN / STAFF / OWNER ONLY)
// =====================================================
router.get(
  "/:id",
  authenticateMiddleware,
  requirePermission(["VIEW_PAYMENTS"]),
  requirePaymentReadOwnership,
  (req, res, next) => paymentController.getPaymentById(req, res, next)
);

// =====================================================
// GET USER PAYMENTS (SELF OR ADMIN/STAFF)
// =====================================================
router.get(
  "/user/:user_id",
  authenticateMiddleware,
  requirePermission(["VIEW_PAYMENTS"]),
  requirePaymentReadOwnership,
  (req, res, next) => paymentController.getUserPayments(req, res, next)
);

// =====================================================
// CREATE PAYMENT (FOR ORDER)
// Authenticated customers are allowed; ownership is enforced in service.
// =====================================================
router.post(
  "/order/:order_id",
  authenticateMiddleware,
  validate(CreatePaymentSchema),
  (req, res, next) => paymentController.createPayment(req, res, next)
);

router.get(
  "/order/:order_id/status",
  authenticateMiddleware,
  (req, res, next) => paymentController.getPaymentStatusForOrder(req, res, next)
);

// =====================================================
// UPDATE PAYMENT (STATUS / REF / ATTEMPTS)
// =====================================================
router.patch(
  "/:id",
  authenticateMiddleware,
  requirePermission(["PROCESS_PAYMENT"]),
  validate(UpdatePaymentSchema),
  (req, res, next) => paymentController.updatePayment(req, res, next)
);

// =====================================================
// DELETE PAYMENT
// =====================================================
router.delete(
  "/:id",
  authenticateMiddleware,
  requirePermission(["REFUND_PAYMENT"]),
  (req, res, next) => paymentController.deletePayment(req, res, next)
);

// =====================================================
// FAIL PAYMENT
// =====================================================
router.post(
  "/:id/fail",
  authenticateMiddleware,
  requirePermission(["REFUND_PAYMENT"]),
  (req, res, next) => paymentController.failPayment(req, res, next)
);

export default router;