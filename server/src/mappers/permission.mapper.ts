import {
  IPermission,
  IRolePermission,
  IUserPermission,
} from "../types/interfaces.types";

/**
 * ======================
 * RAW DB ENTITIES
 * ======================
 */

export type PermissionEntity = {
  id: number;
  name: string;
  description: string | null;
  created_at: Date | null;
};

export type RolePermissionEntity = {
  role_id: number;
  permission_id: number;
  expires_at: Date | null;
  reason: string | null;
  granted_by: number | null;
  created_at: Date;
};

export type UserPermissionEntity = {
  user_id: number;
  permission_id: number;
  expires_at: Date | null;
  reason: string | null;
  granted_by: number | null;
  created_at: Date;
};

/**
 * ======================
 * PERMISSION MAPPER
 * ======================
 */

/**
 * DB → IPermission (internal use)
 */
export const mapPermission = (perm: PermissionEntity): IPermission => {
  return {
    id: perm.id,
    name: perm.name,
    description: perm.description,
    created_at: perm.created_at ? new Date(perm.created_at) : new Date(),
    
  };
};

/**
 * DB → IPermission (API safe response)
 */
export const mapPermissionResponse = (
  perm: PermissionEntity
): IPermission => {
  return {
    id: perm.id,
    name: perm.name,
    description: perm.description,
    created_at: perm.created_at ? new Date(perm.created_at) : new Date(),
  };
};

/**
 * ======================
 * ROLE-PERMISSION MAPPER
 * ======================
 */

/**
 * DB → IRolePermission
 */
export const mapRolePermission = (
  rp: RolePermissionEntity
): IRolePermission => {
  return {
    role_id: rp.role_id,
    permission_id: rp.permission_id,
    expires_at: rp.expires_at,
    reason: rp.reason,
    granted_by: rp.granted_by,
    created_at: rp.created_at,
  };
};

/**
 * ======================
 * USER-PERMISSION MAPPER
 * ======================
 */

/**
 * DB → IUserPermission
 */
export const mapUserPermission = (
  up: UserPermissionEntity
): IUserPermission => {
  return {
    user_id: up.user_id,
    permission_id: up.permission_id,
    expires_at: up.expires_at,
    reason: up.reason,
    granted_by: up.granted_by,
    created_at: up.created_at,
  };
};