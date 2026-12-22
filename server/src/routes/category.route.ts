import { Router } from "express";
import { categoryController } from "../controllers";
import {
  authenticateMiddleware,
  validate,
  requirePermission,
} from "../middlewares";

import {
  CreateCategorySchema,
  UpdateCategorySchema,
  DeleteCategorySchema,
} from "../schemas/category.schema";

const router = Router();

// =====================================================
// CREATE CATEGORY (ADMIN / STAFF)
// =====================================================
router.post(
  "/",
  authenticateMiddleware,
  requirePermission(["CREATE_CATEGORY"]),
  validate(CreateCategorySchema),
  (req, res, next) => categoryController.createCategory(req, res, next)
);

// =====================================================
// GET ALL CATEGORIES (PAGINATED)
// =====================================================
router.get(
  "/",
  authenticateMiddleware,
  requirePermission(["READ_CATEGORY"]),
  (req, res, next) => categoryController.getAllCategories(req, res, next)
);

// =====================================================
// GET CATEGORY BY ID
// =====================================================
router.get(
  "/:id",
  authenticateMiddleware,
  requirePermission(["READ_CATEGORY"]),
  (req, res, next) => categoryController.getCategoryById(req, res, next)
);

// =====================================================
// UPDATE CATEGORY (ADMIN / STAFF)
// =====================================================
router.patch(
  "/:id",
  authenticateMiddleware,
  requirePermission(["UPDATE_CATEGORY"]),
  validate(UpdateCategorySchema),
  (req, res, next) => categoryController.updateCategory(req, res, next)
);

// =====================================================
// DELETE CATEGORY (SOFT DELETE) - ADMIN ONLY
// =====================================================
router.delete(
  "/:id",
  authenticateMiddleware,
  requirePermission(["DELETE_CATEGORY"]),
  validate(DeleteCategorySchema),
  (req, res, next) => categoryController.deleteCategory(req, res, next)
);

export default router;