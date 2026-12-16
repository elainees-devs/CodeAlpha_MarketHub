import { Permission } from "./constants";

export interface PermissionPreset {
  name: string;
  description: string;
  type: "VENDOR" | "STAFF" | "CUSTOMER" | "ADMIN";
  permissions: Permission[];
}

export const PERMISSION_PRESETS: Record<string, PermissionPreset> = {
  VENDOR_BASIC: {
    name: "VENDOR_BASIC",
    description: "Standard vendor permissions",
    type: "VENDOR",
    permissions: [
      "CREATE_PRODUCT", "READ_PRODUCT", "UPDATE_PRODUCT", "DELETE_PRODUCT",
      "READ_ORDER", "UPDATE_ORDER", "MANAGE_VENDOR_PROFILE", "VIEW_VENDOR_DASHBOARD",
    ],
  },
  VENDOR_FULL: {
    name: "VENDOR_FULL",
    description: "Full vendor management permissions",
    type: "VENDOR",
    permissions: [
      "CREATE_PRODUCT", "READ_PRODUCT", "UPDATE_PRODUCT", "DELETE_PRODUCT",
      "PUBLISH_PRODUCT", "UNPUBLISH_PRODUCT", "ADD_PRODUCT_IMAGE", "DELETE_PRODUCT_IMAGE",
      "VIEW_ORDERS", "READ_ORDER", "UPDATE_ORDER", "CANCEL_ORDER",
      "MANAGE_VENDOR_PROFILE", "VIEW_VENDOR_DASHBOARD", "VIEW_VENDOR_ANALYTICS",
      "READ_SHIPMENT", "TRACK_SHIPMENT",
    ],
  },
  STAFF_BASIC: {
    name: "STAFF_BASIC",
    description: "Standard staff read and order permissions",
    type: "STAFF",
    permissions: ["READ_PRODUCT", "READ_ORDER", "UPDATE_ORDER", "READ_USER", "VIEW_SYSTEM_LOGS"],
  },
  STAFF_ADMIN: {
    name: "STAFF_ADMIN",
    description: "Extended staff operations",
    type: "STAFF",
    permissions: [
      "READ_PRODUCT", "UPDATE_PRODUCT", "READ_CATEGORY", "VIEW_ORDERS", "READ_ORDER",
      "UPDATE_ORDER", "READ_DISCOUNT", "CREATE_DISCOUNT", "UPDATE_DISCOUNT",
      "READ_SHIPMENT", "CREATE_SHIPMENT", "UPDATE_SHIPMENT", "TRACK_SHIPMENT",
      "VIEW_PAYMENTS", "PROCESS_PAYMENT", "READ_USER", "VIEW_SYSTEM_LOGS",
    ],
  },
  CUSTOMER_TRIAL: {
    name: "CUSTOMER_TRIAL",
    description: "Temporary trial permissions",
    type: "CUSTOMER",
    permissions: ["CREATE_PRODUCT", "READ_PRODUCT", "READ_ORDER", "UPDATE_ORDER", "VIEW_CART", "UPDATE_CART"],
  },
};

export function getPermissionPreset(name: string): PermissionPreset | undefined {
  return PERMISSION_PRESETS[name];
}

export function listPermissionPresets(): Array<Omit<PermissionPreset, "permissions"> & { permissions: number }> {
  return Object.values(PERMISSION_PRESETS).map((preset) => ({
    name: preset.name,
    description: preset.description,
    type: preset.type,
    permissions: preset.permissions.length,
  }));
}
