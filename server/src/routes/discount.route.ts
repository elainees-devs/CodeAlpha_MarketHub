import { Router } from "express";
import { discountController } from "../controllers";
import {
  authenticateMiddleware,
  validate,
  requirePermission,
} from "../middlewares";

import {
  CreateDiscountSchema,
  UpdateDiscountSchema,
  ValidateDiscountCodeSchema,
  DeleteDiscountIdParamSchema,
  DiscountIdParamSchema,
} from "../schemas";

const router = Router();

// =====================================================
// GET DISCOUNT BY ID
// =====================================================
router.get(
  "/:id",
  authenticateMiddleware,
  requirePermission(["READ_DISCOUNT"]),
  validate(DiscountIdParamSchema),
  (req, res, next) => discountController.getDiscountById(req, res, next)
);

// =====================================================
// GET ALL DISCOUNTS (PAGINATED)
// =====================================================
router.get(
  "/",
  authenticateMiddleware,
  requirePermission(["READ_DISCOUNT"]),
  (req, res, next) => discountController.getAllDiscounts(req, res, next)
);

// =====================================================
// CREATE DISCOUNT (ADMIN / STAFF)
// =====================================================
router.post(
  "/",
  authenticateMiddleware,
  requirePermission(["CREATE_DISCOUNT"]),
  validate(CreateDiscountSchema),
  (req, res, next) => discountController.createDiscount(req, res, next)
);

// =====================================================
// UPDATE DISCOUNT (ADMIN / STAFF)
// =====================================================
router.put(
  "/:id",
  authenticateMiddleware,
  requirePermission(["UPDATE_DISCOUNT"]),
  validate(UpdateDiscountSchema),
  (req, res, next) => discountController.updateDiscount(req, res, next)
);

// =====================================================
// DELETE DISCOUNT (ADMIN ONLY)
// =====================================================
router.delete(
  "/:id",
  authenticateMiddleware,
  requirePermission(["DELETE_DISCOUNT"]),
  validate(DeleteDiscountIdParamSchema),
  (req, res, next) => discountController.deleteDiscount(req, res, next)
);

// =====================================================
// TOGGLE DISCOUNT STATUS (ADMIN / STAFF)
// =====================================================
router.patch(
  "/:id/toggle",
  authenticateMiddleware,
  requirePermission(["UPDATE_DISCOUNT"]),
  validate(DiscountIdParamSchema),
  (req, res, next) => discountController.toggleDiscountStatus(req, res, next)
);

// =====================================================
// VALIDATE DISCOUNT CODE (PUBLIC / AUTH USER)
// =====================================================
router.post(
  "/validate",
  authenticateMiddleware,
  validate(ValidateDiscountCodeSchema),
  (req, res, next) => discountController.validateDiscount(req, res, next)
);

export default router;