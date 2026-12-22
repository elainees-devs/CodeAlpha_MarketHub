import { apiClient } from "./apiClient";

interface PermissionCacheEntry {
  permissions: Set<string>;
  expiresAt: number;
}

class PermissionCache {
  private readonly entries = new Map<string, PermissionCacheEntry>();
  private readonly ttlMs = 5 * 60 * 1000;

  async getPermissions(userId: number | string): Promise<Set<string>> {
    const key = String(userId);
    const cached = this.entries.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.permissions;

    const response = await apiClient.get(`/permissions/users/${key}/effective`);
    const permissions = new Set<string>(response.data?.permissions ?? []);
    this.entries.set(key, { permissions, expiresAt: Date.now() + this.ttlMs });
    return permissions;
  }

  hasPermission(userId: number | string, permission: string): boolean | null {
    const cached = this.entries.get(String(userId));
    if (!cached || cached.expiresAt <= Date.now()) return null;
    return cached.permissions.has(permission);
  }

  invalidate(userId?: number | string): void {
    if (userId === undefined) this.entries.clear();
    else this.entries.delete(String(userId));
  }
}

export const permissionCache = new PermissionCache();
