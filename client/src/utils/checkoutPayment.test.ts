import { describe, expect, it } from "vitest";
import {
  isTerminalCheckoutPaymentStatus,
  paymentStatusToCheckoutState,
  shouldKeepPolling,
  shouldRotateRetryPaymentKey,
} from "./checkoutPayment";

describe("Phase 6 Paybill checkout logic", () => {
  it("maps pending, unknown, failed, cancelled, and success states consistently", () => {
    expect(paymentStatusToCheckoutState("PENDING")).toBe("PAYMENT_PENDING");
    expect(paymentStatusToCheckoutState("PROCESSING")).toBe("PAYMENT_PENDING");
    expect(paymentStatusToCheckoutState("UNKNOWN")).toBe("PAYMENT_UNKNOWN");
    expect(paymentStatusToCheckoutState("FAILED")).toBe("PAYMENT_FAILED");
    expect(paymentStatusToCheckoutState("CANCELLED")).toBe("PAYMENT_FAILED");
    expect(paymentStatusToCheckoutState("SUCCESS")).toBe("PAYMENT_SUCCESS");
    expect(paymentStatusToCheckoutState("COMPLETED")).toBe("PAYMENT_SUCCESS");
  });

  it("recognizes every terminal payment status", () => {
    expect(isTerminalCheckoutPaymentStatus("SUCCESS")).toBe(true);
    expect(isTerminalCheckoutPaymentStatus("COMPLETED")).toBe(true);
    expect(isTerminalCheckoutPaymentStatus("FAILED")).toBe(true);
    expect(isTerminalCheckoutPaymentStatus("CANCELLED")).toBe(true);
    expect(isTerminalCheckoutPaymentStatus("PENDING")).toBe(false);
    expect(isTerminalCheckoutPaymentStatus("PROCESSING")).toBe(false);
    expect(isTerminalCheckoutPaymentStatus("UNKNOWN")).toBe(false);
  });

  it("stops polling after success or failure", () => {
    expect(shouldKeepPolling("PAYMENT_SUCCESS", 2, 12)).toBe(false);
    expect(shouldKeepPolling("PAYMENT_FAILED", 2, 12)).toBe(false);
  });

  it("continues pending polling but stops at attempt limit", () => {
    expect(shouldKeepPolling("PAYMENT_PENDING", 2, 12)).toBe(true);
    expect(shouldKeepPolling("PAYMENT_UNKNOWN", 11, 12)).toBe(true);
    expect(shouldKeepPolling("PAYMENT_UNKNOWN", 12, 12)).toBe(false);
  });

  it("rotates payment idempotency key only for failed or missing attempts", () => {
    expect(shouldRotateRetryPaymentKey(false, "PAYMENT_PENDING")).toBe(true);
    expect(shouldRotateRetryPaymentKey(true, "PAYMENT_FAILED")).toBe(true);
    expect(shouldRotateRetryPaymentKey(true, "PAYMENT_UNKNOWN")).toBe(false);
    expect(shouldRotateRetryPaymentKey(true, "PAYMENT_PROCESSING")).toBe(false);
  });
});
