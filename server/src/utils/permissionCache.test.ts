import { permissionCache } from "./permissionCache";

describe("PermissionCache", () => {
  beforeEach(() => permissionCache.clear());

  it("stores and retrieves permissions", () => {
    permissionCache.set(42, ["READ_PRODUCT", "READ_ORDER"]);
    expect(permissionCache.get(42)).toEqual(["READ_PRODUCT", "READ_ORDER"]);
  });

  it("invalidates one user without affecting another", () => {
    permissionCache.set(1, ["READ_PRODUCT"]);
    permissionCache.set(2, ["READ_ORDER"]);

    permissionCache.invalidate(1);

    expect(permissionCache.get(1)).toBeNull();
    expect(permissionCache.get(2)).toEqual(["READ_ORDER"]);
  });

  it("deduplicates permissions", () => {
    permissionCache.set(3, ["READ_PRODUCT", "READ_PRODUCT"]);
    expect(permissionCache.get(3)).toEqual(["READ_PRODUCT"]);
  });
});
