import Decimal from "decimal.js";

/**
 * =========================
 * ROLES
 * =========================
 */
export const ROLES = ["ADMIN", "CUSTOMER", "STAFF", "VENDOR"] as const;
export type Role = (typeof ROLES)[number];

/**
 * =========================
 * PERMISSIONS
 * =========================
 * Comprehensive permission set for e-commerce system
 * Naming convention: ACTION_RESOURCE
 */
export const PERMISSIONS = [
  // PRODUCT PERMISSIONS
  "CREATE_PRODUCT",
  "READ_PRODUCT",
  "UPDATE_PRODUCT",
  "DELETE_PRODUCT",
  "PUBLISH_PRODUCT",
  "UNPUBLISH_PRODUCT",
  "ADD_PRODUCT_IMAGE",
  "DELETE_PRODUCT_IMAGE",

  // CATEGORY PERMISSIONS
  "CREATE_CATEGORY",
  "READ_CATEGORY",
  "UPDATE_CATEGORY",
  "DELETE_CATEGORY",

  // ORDER PERMISSIONS
  "VIEW_ORDERS",
  "CREATE_ORDER",
  "READ_ORDER",
  "UPDATE_ORDER",
  "CANCEL_ORDER",
  "DELETE_ORDER",

  // USER PERMISSIONS
  "VIEW_USERS",
  "CREATE_USER",
  "READ_USER",
  "UPDATE_USER",
  "DELETE_USER",
  "UPDATE_USER_ROLE",
  "GRANT_PERMISSION",
  "REVOKE_PERMISSION",

  // DISCOUNT PERMISSIONS
  "CREATE_DISCOUNT",
  "READ_DISCOUNT",
  "UPDATE_DISCOUNT",
  "DELETE_DISCOUNT",

  // SHIPMENT PERMISSIONS
  "CREATE_SHIPMENT",
  "READ_SHIPMENT",
  "UPDATE_SHIPMENT",
  "DELETE_SHIPMENT",
  "TRACK_SHIPMENT",

  // PAYMENT PERMISSIONS
  "PROCESS_PAYMENT",
  "REFUND_PAYMENT",
  "VIEW_PAYMENTS",

  // VENDOR PERMISSIONS
  "MANAGE_VENDOR_PROFILE",
  "VIEW_VENDOR_DASHBOARD",
  "VIEW_VENDOR_ANALYTICS",

  // ADMIN PERMISSIONS
  "ACCESS_ADMIN_PANEL",
  "VIEW_SYSTEM_LOGS",
  "MANAGE_SYSTEM_SETTINGS",
  "MANAGE_ROLES",
  "MANAGE_PERMISSIONS",

  // CART PERMISSIONS
  "VIEW_CART",
  "UPDATE_CART",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/**
 * DISCOUNT TYPES
 */
export const DISCOUNT_TYPES = ["PERCENTAGE", "FIXED"] as const;

export type discount_type = (typeof DISCOUNT_TYPES)[number];
 

/**
 * =========================
 * ORDER STATUS
 * =========================
 */
export const ORDER_STATUS = [
  "PENDING",
  "CONFIRMED",
  "SHIPPED",
  "DELIVERED",
  "CANCELLED",
] as const;

export type OrderStatus = (typeof ORDER_STATUS)[number];

/**
 * =========================
 * PAYMENT STATUS
 * =========================
 */
export const PAYMENT_STATUS = [
  "PENDING",
  "PROCESSING",
  "UNKNOWN",
  "SUCCESS",
  "COMPLETED",
  "FAILED",
  "REFUNDED",
  "CANCELLED",
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUS)[number];

/**
 * =========================
 * PAYMENT PROVIDERS
 * =========================
 */
export const PAYMENT_PROVIDERS = [
  "MPESA",
  "MPESA_C2B",
  "STRIPE",
  "PAYPAL",
  "COD",
] as const;

export type PaymentProvider = (typeof PAYMENT_PROVIDERS)[number];

/**
 * =========================
 * SHIPMENT STATUS
 * =========================
 */
export const SHIPMENT_STATUS = [
  "PENDING",
  "PROCESSING",
  "SHIPPED",
  "DELIVERED",
  "CANCELLED",
] as const;


export type ShipmentStatus = (typeof SHIPMENT_STATUS)[number];

/**
 * =========================
 * HELPER: ROLE PERMISSIONS MAP
 * (Optional but VERY useful for RBAC)
 * Maps default permissions for each role
 * =========================
 */
export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  ADMIN: [
    // ADMIN has all permissions
    "CREATE_PRODUCT",
    "READ_PRODUCT",
    "UPDATE_PRODUCT",
    "DELETE_PRODUCT",
    "PUBLISH_PRODUCT",
    "UNPUBLISH_PRODUCT",
    "ADD_PRODUCT_IMAGE",
    "DELETE_PRODUCT_IMAGE",
    "CREATE_CATEGORY",
    "READ_CATEGORY",
    "UPDATE_CATEGORY",
    "DELETE_CATEGORY",
    "VIEW_ORDERS",
    "CREATE_ORDER",
    "READ_ORDER",
    "UPDATE_ORDER",
    "CANCEL_ORDER",
    "DELETE_ORDER",
    "VIEW_USERS",
    "CREATE_USER",
    "READ_USER",
    "UPDATE_USER",
    "DELETE_USER",
    "UPDATE_USER_ROLE",
    "GRANT_PERMISSION",
    "REVOKE_PERMISSION",
    "CREATE_DISCOUNT",
    "READ_DISCOUNT",
    "UPDATE_DISCOUNT",
    "DELETE_DISCOUNT",
    "CREATE_SHIPMENT",
    "READ_SHIPMENT",
    "UPDATE_SHIPMENT",
    "DELETE_SHIPMENT",
    "TRACK_SHIPMENT",
    "PROCESS_PAYMENT",
    "REFUND_PAYMENT",
    "VIEW_PAYMENTS",
    "ACCESS_ADMIN_PANEL",
    "VIEW_SYSTEM_LOGS",
    "MANAGE_SYSTEM_SETTINGS",
    "MANAGE_ROLES",
    "MANAGE_PERMISSIONS",
    "VIEW_CART",
    "UPDATE_CART",
  ],

  VENDOR: [
    // VENDOR can manage their own products
    "CREATE_PRODUCT",
    "READ_PRODUCT",
    "UPDATE_PRODUCT",
    "DELETE_PRODUCT",
    "PUBLISH_PRODUCT",
    "UNPUBLISH_PRODUCT",
    "ADD_PRODUCT_IMAGE",
    "DELETE_PRODUCT_IMAGE",
    // VENDOR can view their orders
    "VIEW_ORDERS",
    "READ_ORDER",
    "UPDATE_ORDER",
    "CANCEL_ORDER",
    // VENDOR can manage their profile
    "MANAGE_VENDOR_PROFILE",
    "VIEW_VENDOR_DASHBOARD",
    "VIEW_VENDOR_ANALYTICS",
    // VENDOR can track shipments
    "READ_SHIPMENT",
    "TRACK_SHIPMENT",
    // VENDOR can view cart
    "VIEW_CART",
  ],

  STAFF: [
    // STAFF can view orders
    "VIEW_ORDERS",
    "READ_ORDER",
    "UPDATE_ORDER",
    // STAFF can read products
    "READ_PRODUCT",
    "READ_CATEGORY",
    // STAFF can track shipments
    "READ_SHIPMENT",
    "TRACK_SHIPMENT",
    // STAFF can read users (but not modify)
    "READ_USER",
    "READ_DISCOUNT",
    // STAFF can view system logs
    "VIEW_SYSTEM_LOGS",
    // STAFF can view payments
    "VIEW_PAYMENTS",
  ],

  CUSTOMER: [
    // CUSTOMER has limited permissions
    // Can read products/categories
    "READ_PRODUCT",
    "READ_CATEGORY",
    // Can create and manage orders
    "CREATE_ORDER",
    "READ_ORDER",
    "CANCEL_ORDER",
    // Can manage cart
    "VIEW_CART",
    "UPDATE_CART",
    // Can track their shipments
    "TRACK_SHIPMENT",
    // Can view their own profile (read-only)
    "READ_USER",
  ],
};