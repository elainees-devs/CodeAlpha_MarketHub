import { Router } from "express";
import { paymentController } from "../controllers";
import { validate, authenticateMiddleware, requirePermission } from "../middlewares";
import {
  CreatePaymentSchema,
  UpdatePaymentSchema,
} from "../schemas/payment.schema";

const router = Router();

router.post(
  "/callback/mpesa",
  (req, res, next) => paymentController.handleMpesaCallback(req, res, next)
);

// =====================================================
// GET PAYMENT BY ID (ADMIN / STAFF / OWNER ONLY)
// =====================================================
router.get(
  "/:id",
  authenticateMiddleware,
  requirePermission(["VIEW_PAYMENTS"]),
  (req, res, next) => paymentController.getPaymentById(req, res, next)
);

// =====================================================
// GET USER PAYMENTS (SELF OR ADMIN/STAFF)
// =====================================================
router.get(
  "/user/:user_id",
  authenticateMiddleware,
  requirePermission(["VIEW_PAYMENTS"]),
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
// MARK PAYMENT SUCCESS
// =====================================================
router.patch(
  "/:id/success",
  authenticateMiddleware,
  requirePermission(["PROCESS_PAYMENT"]),
  (req, res, next) => paymentController.markPaymentSuccess(req, res, next)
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