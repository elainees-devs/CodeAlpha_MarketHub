import Decimal from "decimal.js";

export const MAX_KES_AMOUNT = 100_000_000;

export class MpesaAmountError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MpesaAmountError";
  }
}

export const normalizeKesAmount = (value: unknown): number => {
  if (value === null || value === undefined) {
    throw new MpesaAmountError("M-Pesa amount is required");
  }

  let amount: Decimal;
  try {
    amount = new Decimal(typeof value === "object" && "toString" in value
      ? String((value as { toString: () => string }).toString())
      : String(value));
  } catch {
    throw new MpesaAmountError("M-Pesa amount must be a valid KES amount");
  }

  if (!amount.isFinite()) {
    throw new MpesaAmountError("M-Pesa amount must be finite");
  }
  if (amount.lte(0)) {
    throw new MpesaAmountError("M-Pesa amount must be greater than zero");
  }
  if (!amount.isInteger()) {
    throw new MpesaAmountError("M-Pesa amount must be a whole shilling amount");
  }
  if (amount.gt(MAX_KES_AMOUNT)) {
    throw new MpesaAmountError(`M-Pesa amount must not exceed ${MAX_KES_AMOUNT} KES`);
  }

  return amount.toNumber();
};

export const kesAmountsMatch = (first: unknown, second: unknown): boolean => {
  try {
    return normalizeKesAmount(first) === normalizeKesAmount(second);
  } catch {
    return false;
  }
};
