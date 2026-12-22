export type CheckoutPaymentStatus =
  | "PENDING"
  | "PROCESSING"
  | "UNKNOWN"
  | "SUCCESS"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED";

export type CheckoutPaymentState =
  | "IDLE"
  | "PAYMENT_PENDING"
  | "PAYMENT_PROCESSING"
  | "PAYMENT_UNKNOWN"
  | "PAYMENT_SUCCESS"
  | "PAYMENT_FAILED";

export const isTerminalCheckoutPaymentStatus = (
  status: CheckoutPaymentStatus,
): boolean => status === "SUCCESS" || status === "COMPLETED" || status === "FAILED" || status === "CANCELLED";

export const shouldKeepPolling = (
  state: CheckoutPaymentState,
  attempts: number,
  maxAttempts: number,
): boolean => {
  if (attempts >= maxAttempts) return false;
  return state !== "PAYMENT_SUCCESS" && state !== "PAYMENT_FAILED";
};

export const paymentStatusToCheckoutState = (
  status: CheckoutPaymentStatus,
): CheckoutPaymentState => {
  if (status === "SUCCESS" || status === "COMPLETED") return "PAYMENT_SUCCESS";
  if (status === "UNKNOWN") return "PAYMENT_UNKNOWN";
  if (status === "FAILED" || status === "CANCELLED") return "PAYMENT_FAILED";
  return "PAYMENT_PENDING";
};

export const shouldRotateRetryPaymentKey = (
  hasPaymentKey: boolean,
  state: CheckoutPaymentState,
): boolean => !hasPaymentKey || state === "PAYMENT_FAILED";
