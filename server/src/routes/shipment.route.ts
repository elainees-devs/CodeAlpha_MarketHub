import { Router } from "express";
import { shipmentController } from "../controllers/shipment.controller";
import {
  validate,
  authenticateMiddleware,
  requirePermission,
} from "../middlewares";

import {
  CreateShipmentSchema,
  UpdateShipmentSchema,
  DeleteShipmentSchema,
} from "../schemas";

const router = Router();

// =====================================================
// GET ALL SHIPMENTS (ADMIN / STAFF)
// =====================================================
router.get(
  "/",
  authenticateMiddleware,
  requirePermission(["READ_SHIPMENT"]),
  (req, res, next) => shipmentController.getAllShipments(req, res, next)
);

// =====================================================
// GET SHIPMENT BY ID (ADMIN / STAFF / USER)
// =====================================================
router.get(
  "/:id",
  authenticateMiddleware,
  requirePermission(["READ_SHIPMENT", "TRACK_SHIPMENT"]),
  (req, res, next) => shipmentController.getShipmentById(req, res, next)
);

// =====================================================
// CREATE SHIPMENT (ADMIN / STAFF / VENDOR)
// =====================================================
router.post(
  "/",
  authenticateMiddleware,
  requirePermission(["CREATE_SHIPMENT"]),
  validate(CreateShipmentSchema),
  (req, res, next) => shipmentController.createShipment(req, res, next)
);

// =====================================================
// UPDATE SHIPMENT (ADMIN / STAFF)
// =====================================================
router.patch(
  "/:id",
  authenticateMiddleware,
  requirePermission(["UPDATE_SHIPMENT"]),
  validate(UpdateShipmentSchema),
  (req, res, next) => shipmentController.updateShipment(req, res, next)
);

// =====================================================
// DELETE SHIPMENT (ADMIN ONLY)
// =====================================================
router.delete(
  "/:id",
  authenticateMiddleware,
  requirePermission(["DELETE_SHIPMENT"]),
  validate(DeleteShipmentSchema),
  (req, res, next) => shipmentController.deleteShipment(req, res, next)
);

export default router;