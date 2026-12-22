import { Response, NextFunction } from "express";
import { ApiError, prisma } from "../utils";
import { AuthRequest } from "./auth.middleware";
import { logPermissionAudit } from "../utils/permissionAudit";
import { permissionCache } from "../utils/permissionCache";

/**
 * Check if user has required permission
 * Supports both role-based permissions and direct user permissions
 * 
 * @param requiredPermissions - Array of permission names (OR logic - user needs at least one)
 * @example
 *   router.post("/products", 
 *     authenticateMiddleware,
 *     requirePermission(["CREATE_PRODUCT"])
 *   )
 */
export const requirePermission = (requiredPermissions: string[]) => {
  return async (req: AuthRequest, _res: Response, next: NextFunction) => {
    try {
      const user = req.user;

      if (!user) {
        return next(new ApiError(401, "Unauthorized: No user found"));
      }

      // Get user's permissions from database
      // This includes both role-based and direct user permissions
      const userPermissions = await getUserPermissions(user.id);

      // Check if user has at least one of the required permissions
      const hasPermission = requiredPermissions.some((perm) =>
        userPermissions.includes(perm)
      );

      if (!hasPermission) {
        void logPermissionAudit({
          timestamp: new Date(),
          userId: user.id,
          action: "DENY_PERMISSION",
          resourceType: "PERMISSION",
          resourceId: requiredPermissions.join("|"),
          permission: requiredPermissions.join("|"),
          reason: "Insufficient permissions",
          ipAddress: req.ip,
          userAgent: req.get("user-agent"),
          status: "FAILURE",
        });
        return next(
          new ApiError(
            403,
            "Forbidden: Insufficient permissions to access this resource"
          )
        );
      }

      next();
    } catch (error) {
      next(error);
    }
  };
};

/**
 * Get all permissions for a user
 * Combines both role-based and direct user permissions
 * Uses caching for performance
 */
export async function getUserPermissions(userId: number): Promise<string[]> {
  try {
    const useCache = process.env.NODE_ENV !== "test";
    const cached = useCache ? permissionCache.get(userId) : null;
    if (cached) return cached;

    // Get permissions through roles
    const rolePermissions = await prisma.user_roles.findMany({
      where: { user_id: userId },
      include: {
        roles: {
          include: {
            role_permissions: {
              include: {
                permissions: true,
              },
            },
          },
        },
      },
    });

    // Extract permission names from roles
    const permissionsFromRoles = new Set<string>();
    const now = new Date();
    rolePermissions.forEach((ur) => {
      ur.roles.role_permissions.forEach((rp: any) => {
        if (!rp.expires_at || new Date(rp.expires_at) > now) {
          permissionsFromRoles.add(rp.permissions.name);
        }
      });
    });

    // Get direct user permissions
    const directPermissions = await prisma.user_permissions.findMany({
      where: { user_id: userId },
      include: {
        permissions: true,
      },
    });

    // Extract permission names from direct grants
    const permissionsFromUser = new Set<string>();
    directPermissions.forEach((up: any) => {
      if (!up.expires_at || new Date(up.expires_at) > now) {
        permissionsFromUser.add(up.permissions.name);
      }
    });

    // Combine both sets (remove duplicates automatically with Set)
    const allPermissions = new Set([
      ...permissionsFromRoles,
      ...permissionsFromUser,
    ]);

    const result = Array.from(allPermissions);
    if (useCache) permissionCache.set(userId, result);
    return result;
  } catch (error) {
    console.error(`Error fetching permissions for user ${userId}:`, error);
    return [];
  }
}

/**
 * Check if user has permission to perform action on specific resource
 * Useful for resource-level authorization
 * 
 * @param resourceType - Type of resource (e.g., "PRODUCT", "ORDER")
 * @param action - Action to perform (e.g., "DELETE")
 * @param ownerCheck - Optional function to verify ownership
 * @example
 *   router.delete("/products/:id",
 *     authenticateMiddleware,
 *     checkResourcePermission(
 *       "PRODUCT",
 *       "DELETE",
 *       async (userId, productId) => {
 *         const product = await Product.findById(productId);
 *         return product.vendor_id === userId;
 *       }
 *     )
 *   )
 */
export const checkResourcePermission = (
  resourceType: string,
  action: string,
  ownerCheck?: (userId: number, resourceId: string | number) => Promise<boolean>
) => {
  return async (req: AuthRequest, _res: Response, next: NextFunction) => {
    try {
      const user = req.user;

      if (!user) {
        return next(new ApiError(401, "Unauthorized: No user found"));
      }

      // Build permission name: ACTION_RESOURCE (e.g., DELETE_PRODUCT)
      const permissionName = `${action}_${resourceType}`;

      // Get user's permissions
      const userPermissions = await getUserPermissions(user.id);

      // Check if user has the base permission
      if (!userPermissions.includes(permissionName)) {
        const rawResourceId = req.params.id || req.params.resourceId;
        const auditResourceId = Array.isArray(rawResourceId) ? rawResourceId[0] : rawResourceId;
        void logPermissionAudit({
          timestamp: new Date(),
          userId: user.id,
          action: "DENY_PERMISSION",
          resourceType,
          resourceId: auditResourceId,
          permission: permissionName,
          reason: "Insufficient permissions",
          ipAddress: req.ip,
          userAgent: req.get("user-agent"),
          status: "FAILURE",
        });
        return next(
          new ApiError(
            403,
            `Forbidden: Permission denied for action ${action} on ${resourceType}`
          )
        );
      }

      // If ownership check provided, verify ownership (ADMIN bypasses)
      if (ownerCheck) {
        const userRoles = (user.roles || []).map((r: any) => r.name);
        const isAdmin = userRoles.includes("ADMIN");
        if (!isAdmin) {
          let resourceId = req.params.id || req.params.resourceId;

          // Handle string array values
          if (Array.isArray(resourceId)) {
            resourceId = resourceId[0];
          }

          if (!resourceId) {
            return next(
              new ApiError(400, "Resource ID not provided in request")
            );
          }

          const isOwner = await ownerCheck(user.id, resourceId as string);

          if (!isOwner) {
            void logPermissionAudit({
              timestamp: new Date(),
              userId: user.id,
              action: "DENY_OWNERSHIP",
              resourceType,
              resourceId,
              permission: permissionName,
              reason: "Resource ownership verification failed",
              ipAddress: req.ip,
              userAgent: req.get("user-agent"),
              status: "FAILURE",
            });
            return next(
              new ApiError(
                403,
                `Forbidden: You do not have permission to ${action.toLowerCase()} this ${resourceType.toLowerCase()}`
              )
            );
          }
        }
      }

      next();
    } catch (error) {
      next(error);
    }
  };
};

/**
 * Legacy role middleware - kept for backward compatibility
 * Internally uses permission checking
 * 
 * @deprecated Use requirePermission() instead for new code
 */
export const requireRole = (allowedRoles: string[]) => {
  return (req: AuthRequest, _res: Response, next: NextFunction) => {
    const user = req.user;

    if (!user) {
      return next(new ApiError(401, "Unauthorized: No user found"));
    }

    // Extract role names safely from IRole[]
    const userRoles = (user.roles || []).map((role) => role.name);

    const hasRole = userRoles.some((roleName) =>
      allowedRoles.includes(roleName)
    );

    if (!hasRole) {
      return next(new ApiError(403, "Forbidden: Access denied"));
    }

    next();
  };
};
