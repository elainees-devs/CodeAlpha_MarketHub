import { Router } from "express";
import { orderController } from "../controllers";
import {
  authenticateMiddleware,
  validate,
  requireRole,
  requirePermission,
} from "../middlewares";
import { ApiError, prisma } from "../utils";
import { AuthRequest } from "../middlewares/auth.middleware";

import {
  CreateOrderSchema,
  UpdateOrderSchema,
  DeleteOrderSchema,
} from "../schemas";

const router = Router();

const isOrderOwner = async (userId: number, orderId: string | number) => {
  const id = Number(orderId);
  if (isNaN(id)) return false;
  const order = await prisma.orders.findUnique({ where: { id }, select: { user_id: true } });
  if (!order) return false;
  return order.user_id === userId;
};

const requireOrderOwnerOrAdminStaff = async (req: AuthRequest, _res: any, next: any) => {
  try {
    const user = req.user;
    if (!user) return next(new ApiError(401, "Unauthorized: No user found"));
    const roles = (user.roles || []).map((r: any) => r.name);
    if (roles.includes("ADMIN") || roles.includes("STAFF")) return next();
    const id = Number(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);
    if (!id || isNaN(id)) return next(new ApiError(400, "Valid Order ID is required"));
    const ok = await isOrderOwner(user.id, id);
    if (!ok) return next(new ApiError(403, "Forbidden: You do not have access to this order"));
    return next();
  } catch (e) { return next(e); }
};

const requireOrderOwnerOrAdmin = async (req: AuthRequest, _res: any, next: any) => {
  try {
    const user = req.user;
    if (!user) return next(new ApiError(401, "Unauthorized: No user found"));
    const roles = (user.roles || []).map((r: any) => r.name);
    if (roles.includes("ADMIN")) return next();
    const id = Number(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);
    if (!id || isNaN(id)) return next(new ApiError(400, "Valid Order ID is required"));
    const ok = await isOrderOwner(user.id, id);
    if (!ok) return next(new ApiError(403, "Forbidden: You do not have access to this order"));
    return next();
  } catch (e) { return next(e); }
};

// GET ORDERS (customer: own; admin/staff: all)
router.get(
  "/",
  authenticateMiddleware,
  requirePermission(["READ_ORDER"]),
  (req, res, next) => orderController.getAllOrders(req, res, next)
);

// GET ORDER BY ID (owner or ADMIN/STAFF)
router.get(
  "/:id",
  authenticateMiddleware,
  requirePermission(["READ_ORDER"]),
  requireOrderOwnerOrAdminStaff,
  (req, res, next) => orderController.getOrderById(req, res, next)
);

// GET USER ORDERS (own or ADMIN/STAFF)
router.get(
  "/user/:user_id",
  authenticateMiddleware,
  requirePermission(["READ_ORDER"]),
  async (req: AuthRequest, _res, next) => {
    try {
      const user = req.user;
      if (!user) return next(new ApiError(401, "Unauthorized: No user found"));
      const roles = (user.roles || []).map((r: any) => r.name);
      if (roles.includes("ADMIN") || roles.includes("STAFF")) return next();
      const targetId = Number(Array.isArray(req.params.user_id) ? req.params.user_id[0] : req.params.user_id);
      if (targetId !== user.id) return next(new ApiError(403, "Forbidden: Cannot view other users' orders"));
      return next();
    } catch (e) { return next(e); }
  },
  (req, res, next) => orderController.getUserOrders(req, res, next)
);

// CREATE ORDER (authenticated; customer checkout creates for self)
router.post(
  "/",
  authenticateMiddleware,
  requirePermission(["CREATE_ORDER"]),
  validate(CreateOrderSchema),
  (req, res, next) => orderController.createBaseOrder(req, res, next)
);

// CHECKOUT QUOTE
router.post(
  "/checkout/quote",
  authenticateMiddleware,
  requirePermission(["CREATE_ORDER"]),
  validate(CreateOrderSchema),
  (req, res, next) => orderController.quoteCheckout(req, res, next)
);

// CHECKOUT
router.post(
  "/checkout",
  authenticateMiddleware,
  requirePermission(["CREATE_ORDER"]),
  validate(CreateOrderSchema),
  (req, res, next) => orderController.placeOrder(req, res, next)
);

// UPDATE ORDER (owner or ADMIN/STAFF)
router.patch(
  "/:id",
  authenticateMiddleware,
  requirePermission(["UPDATE_ORDER"]),
  requireOrderOwnerOrAdminStaff,
  validate(UpdateOrderSchema),
  (req, res, next) => orderController.updateOrder(req, res, next)
);

// CANCEL ORDER (owner or ADMIN)
router.patch(
  "/:id/cancel",
  authenticateMiddleware,
  requirePermission(["CANCEL_ORDER"]),
  requireOrderOwnerOrAdmin,
  (req, res, next) => orderController.cancelOrder(req, res, next)
);

// DELETE ORDER (owner or ADMIN)
router.delete(
  "/:id",
  authenticateMiddleware,
  requirePermission(["DELETE_ORDER"]),
  requireOrderOwnerOrAdmin,
  validate(DeleteOrderSchema),
  (req, res, next) => orderController.deleteOrder(req, res, next)
);

export default router;
