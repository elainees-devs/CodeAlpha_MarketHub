import { Router } from "express";
import { productController } from "../controllers/product.controller";
import {
  authenticateMiddleware,
  requirePermission,
  checkResourcePermission,
  validate,
} from "../middlewares";
import {
  CreateProductSchema,
  UpdateProductSchema,
} from "../schemas";
import { uploadProductImage } from "../utils";
import { prisma, ApiError } from "../utils";
import { AuthRequest } from "../middlewares/auth.middleware";

const router = Router();

const isProductOwner = async (userId: number, productId: string | number) => {
  const id = Number(productId);
  if (isNaN(id)) return false;
  const product = await prisma.products.findUnique({
    where: { id },
    select: { vendor_id: true } as any,
  }) as any;
  if (!product) return false;
  return product.vendor_id === userId;
};

// Ownership check for routes that use :productId param
const requireProductOwnerByParam = (paramName: string) => {
  return async (req: AuthRequest, _res: any, next: any) => {
    try {
      const user = req.user;
      if (!user) return next(new ApiError(401, "Unauthorized: No user found"));
      const isAdmin = (user.roles || []).some((r: any) => r.name === "ADMIN");
      if (isAdmin) return next();
      const raw = (req.params as any)[paramName];
      const id = Number(Array.isArray(raw) ? raw[0] : raw);
      if (!id || isNaN(id)) return next(new ApiError(400, "Invalid ID"));
      const ok = await isProductOwner(user.id, id);
      if (!ok) return next(new ApiError(403, "Forbidden: You do not own this product"));
      return next();
    } catch (e) { return next(e); }
  };
};

// =====================================================
// GET ALL PRODUCTS (PUBLIC)
// =====================================================
router.get("/", (req, res, next) =>
  productController.getAllProducts(req, res, next)
);

// =====================================================
// GET PRODUCT BY ID (PUBLIC)
// =====================================================
router.get("/:id", (req, res, next) =>
  productController.getProductById(req, res, next)
);

// =====================================================
// CREATE PRODUCT (VENDOR/ADMIN with permission)
// =====================================================
router.post(
  "/",
  authenticateMiddleware,
  requirePermission(["CREATE_PRODUCT"]),
  uploadProductImage.array("images", 5),
  validate(CreateProductSchema),
  (req, res, next) => productController.createProduct(req, res, next)
);

// =====================================================
// UPDATE PRODUCT (OWNER or ADMIN)
// =====================================================
router.put(
  "/:id",
  authenticateMiddleware,
  checkResourcePermission("PRODUCT", "UPDATE", isProductOwner),
  validate(UpdateProductSchema),
  (req, res, next) => productController.updateProduct(req, res, next)
);

// =====================================================
// DELETE PRODUCT (OWNER or ADMIN)
// =====================================================
router.delete(
  "/:id",
  authenticateMiddleware,
  checkResourcePermission("PRODUCT", "DELETE", isProductOwner),
  (req, res, next) => productController.deleteProduct(req, res, next)
);

// =====================================================
// ADD IMAGES (OWNER or ADMIN with permission)
// =====================================================
router.post(
  "/:id/images",
  authenticateMiddleware,
  requirePermission(["ADD_PRODUCT_IMAGE"]),
  requireProductOwnerByParam("id"),
  uploadProductImage.array("images", 5),
  (req, res, next) => productController.addProductImages(req, res, next)
);

// =====================================================
// SET MAIN IMAGE (OWNER or ADMIN)
// =====================================================
router.patch(
  "/:productId/images/:imageId/main",
  authenticateMiddleware,
  requirePermission(["UPDATE_PRODUCT"]),
  requireProductOwnerByParam("productId"),
  (req, res, next) => productController.setMainImage(req, res, next)
);

export default router;
