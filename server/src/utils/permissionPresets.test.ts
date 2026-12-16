import { getPermissionPreset, listPermissionPresets, PERMISSION_PRESETS } from "./permissionPresets";

describe("Permission presets", () => {
  it("returns the named preset", () => {
    expect(getPermissionPreset("VENDOR_BASIC")?.name).toBe("VENDOR_BASIC");
  });

  it("returns an unknown preset as undefined", () => {
    expect(getPermissionPreset("UNKNOWN_PRESET")).toBeUndefined();
  });

  it("lists immutable preset summaries", () => {
    const presets = listPermissionPresets();
    expect(presets.length).toBe(Object.keys(PERMISSION_PRESETS).length);
    expect(presets.find((preset) => preset.name === "STAFF_BASIC")?.permissions).toBeGreaterThan(0);
  });

  it("contains valid VENDOR_BASIC permissions", () => {
    expect(getPermissionPreset("VENDOR_BASIC")?.permissions).toEqual(expect.arrayContaining([
      "CREATE_PRODUCT",
      "READ_PRODUCT",
      "UPDATE_PRODUCT",
      "READ_ORDER",
    ]));
  });
});
