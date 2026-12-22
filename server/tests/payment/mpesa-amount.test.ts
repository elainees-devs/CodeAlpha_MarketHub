import {
  normalizeKesAmount,
  kesAmountsMatch,
  MpesaAmountError,
  MAX_KES_AMOUNT,
} from "../../src/utils/mpesaAmount";

describe("M-Pesa KES amount normalization", () => {
  it("accepts a whole-shilling order", () => {
    expect(normalizeKesAmount("1250")).toBe(1250);
    expect(normalizeKesAmount(1250)).toBe(1250);
  });

  it("rejects a fractional order total instead of rounding", () => {
    expect(() => normalizeKesAmount("1250.50")).toThrow(MpesaAmountError);
  });

  it("rejects zero and negative amounts", () => {
    expect(() => normalizeKesAmount(0)).toThrow("greater than zero");
    expect(() => normalizeKesAmount(-1)).toThrow("greater than zero");
  });

  it("rejects non-finite and extremely large amounts", () => {
    expect(() => normalizeKesAmount(Number.NaN)).toThrow("finite");
    expect(() => normalizeKesAmount(MAX_KES_AMOUNT + 1)).toThrow("must not exceed");
  });

  it("rejects callback amount mismatches", () => {
    expect(kesAmountsMatch(1250, 1249)).toBe(false);
    expect(kesAmountsMatch("1250.50", 1250)).toBe(false);
  });

  it("accepts duplicate callback matching the same normalized amount", () => {
    expect(kesAmountsMatch("1250", 1250)).toBe(true);
  });

  it("rejects a very large string amount", () => {
    expect(() => normalizeKesAmount("99999999999999999999")).toThrow("must not exceed");
  });
});
