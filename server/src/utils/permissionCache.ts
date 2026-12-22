interface CacheEntry {
  permissions: string[];
  expiresAt: number;
}

class PermissionCache {
  private readonly entries = new Map<number, CacheEntry>();
  private readonly ttlMs = 5 * 60 * 1000;
  private readonly maxEntries = 1000;

  get(userId: number): string[] | null {
    const entry = this.entries.get(userId);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.entries.delete(userId);
      return null;
    }
    return entry.permissions;
  }

  set(userId: number, permissions: string[]): void {
    if (this.entries.size >= this.maxEntries && !this.entries.has(userId)) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    this.entries.set(userId, {
      permissions: [...new Set(permissions)],
      expiresAt: Date.now() + this.ttlMs,
    });
  }

  invalidate(userId: number): void {
    this.entries.delete(userId);
  }

  clear(): void {
    this.entries.clear();
  }

  size(): number {
    return this.entries.size;
  }
}

export const permissionCache = new PermissionCache();
