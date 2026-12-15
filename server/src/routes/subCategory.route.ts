import { Router } from "express";
import { subcategoryController } from "../controllers";
import { authenticateMiddleware, validate, requirePermission } from "../middlewares";
import {
  CreateSubcategorySchema,
  UpdateSubcategorySchema,
  DeleteSubcategorySchema,
} from "../schemas/subcategory.schema";

const router = Router();

// =====================================================
// GET ALL SUBCATEGORIES
// =====================================================
router.get("/", (req, res, next) =>
  subcategoryController.getAllSubcategories(req, res, next)
);

// =====================================================
// GET SUBCATEGORY BY ID
// =====================================================
router.get("/:id", (req, res, next) =>
  subcategoryController.getSubcategoryById(req, res, next)
);

// =====================================================
// CREATE SUBCATEGORY
// =====================================================
router.post(
  "/",
  authenticateMiddleware,
  requirePermission(["CREATE_CATEGORY"]),
  validate(CreateSubcategorySchema),
  (req, res, next) =>
    subcategoryController.createSubcategory(req, res, next)
);

// =====================================================
// UPDATE SUBCATEGORY
// =====================================================
router.put(
  "/:id",
  authenticateMiddleware,
  requirePermission(["UPDATE_CATEGORY"]),
  validate(UpdateSubcategorySchema),
  (req, res, next) =>
    subcategoryController.updateSubcategory(req, res, next)
);

// =====================================================
// DELETE SUBCATEGORY (SOFT DELETE)
// =====================================================
router.delete("/:id", authenticateMiddleware, requirePermission(["DELETE_CATEGORY"]), (req, res, next) =>
  subcategoryController.deleteSubcategory(req, res, next)
);

// =====================================================
// GET SUBCATEGORIES BY CATEGORY
// =====================================================
router.get("/category/:category_id", (req, res, next) =>
  subcategoryController.getByCategory(req, res, next)
);

export default router;