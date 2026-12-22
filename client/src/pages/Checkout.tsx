import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { clearCart } from "../features/cart/cartSlice";
import { useAppDispatch, useAppSelector } from "../app/hooks";

import { orderApi, type CheckoutPricing } from "../services/orderService";
import ShipmentForm from "../components/checkout/ShipmentForm";
import BackButton from "../components/shared/BackButton";
import PlaceOrderButton from "../components/checkout/PlaceOrderButton";
import type { ShipmentFormData } from "../features/shipment/types";
import { paymentApi, type PaymentMethod } from "../services";
import {
  paymentStatusToCheckoutState,
  shouldRotateRetryPaymentKey,
  shouldKeepPolling,
  type CheckoutPaymentStatus,
} from "../utils/checkoutPayment";


type Step = "review" | "details" | "confirm" | "payment";
type PaymentState = "IDLE" | "PAYMENT_PENDING" | "PAYMENT_PROCESSING" | "PAYMENT_UNKNOWN" | "PAYMENT_SUCCESS" | "PAYMENT_FAILED";

const CHECKOUT_PAYMENT_SESSION_KEY = "checkout-payment-session-v1";
const POLL_INTERVAL_MS = 5000;
const MAX_AUTO_POLL_ATTEMPTS = 12;
const CHECKOUT_SESSION_TTL_MS = 24 * 60 * 60 * 1000;

type PersistedPaymentSession = {
  orderId?: number;
  paymentMethod: PaymentMethod;
  paymentPhone: string;
  checkoutKey: string;
  paymentKey?: string;
  shipmentData?: ShipmentFormData;
  pollAttempts: number;
  updatedAt: number;
};

const createIdempotencyKey = (prefix: "checkout" | "payment", orderId?: number): string => {
  const randomPart = Math.random().toString(36).slice(2, 14);
  const timePart = Date.now().toString(36);
  return `${prefix}-${orderId ?? "new"}-${timePart}-${randomPart}`;
};

const readPersistedSession = (): PersistedPaymentSession | null => {
  try {
    const raw = window.localStorage.getItem(CHECKOUT_PAYMENT_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedPaymentSession;
    if (!parsed || typeof parsed.checkoutKey !== "string") return null;
    if (typeof parsed.updatedAt !== "number") return null;
    if (Date.now() - parsed.updatedAt > CHECKOUT_SESSION_TTL_MS) return null;
    return parsed;
  } catch {
    return null;
  }
};

const writePersistedSession = (session: PersistedPaymentSession) => {
  window.localStorage.setItem(
    CHECKOUT_PAYMENT_SESSION_KEY,
    JSON.stringify({ ...session, updatedAt: Date.now() }),
  );
};

const clearPersistedSession = () => {
  window.localStorage.removeItem(CHECKOUT_PAYMENT_SESSION_KEY);
};

const Checkout: React.FC = () => {
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const cart = useAppSelector((state) => state.cart.items);

  const [initialPersistedSession] = useState(readPersistedSession);
  const [loading, setLoading] = useState(false);
  const [pricingLoading, setPricingLoading] = useState(false);
  const [pricingError, setPricingError] = useState<string | null>(null);
  const [pricing, setPricing] = useState<CheckoutPricing | null>(null);
  const hasRestorableOrder = typeof initialPersistedSession?.orderId === "number";
  const [step, setStep] = useState<Step>(hasRestorableOrder ? "payment" : initialPersistedSession ? "details" : "review");
  const [paymentState, setPaymentState] = useState<PaymentState>(hasRestorableOrder ? "PAYMENT_PENDING" : "IDLE");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(initialPersistedSession?.paymentMethod ?? "COD");
  const [createdOrderId, setCreatedOrderId] = useState<number | null>(initialPersistedSession?.orderId ?? null);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [paymentPhone, setPaymentPhone] = useState(initialPersistedSession?.paymentPhone ?? "");
  const [c2bInstructions, setC2bInstructions] = useState<{
    paybillNumber: string;
    accountReference: string;
    amount: number;
  } | null>(null);
  const [autoPollCount, setAutoPollCount] = useState(() => Math.min(initialPersistedSession?.pollAttempts ?? 0, MAX_AUTO_POLL_ATTEMPTS));
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);

  const [shipmentData, setShipmentData] = useState<ShipmentFormData | null>(initialPersistedSession?.shipmentData ?? null);

  const placeOrderInFlightRef = useRef(false);
  const paymentInFlightRef = useRef(false);
  const statusCheckInFlightRef = useRef(false);
  const checkoutIdempotencyKeyRef = useRef(initialPersistedSession?.checkoutKey ?? createIdempotencyKey("checkout"));
  const paymentIdempotencyKeyRef = useRef<string | null>(initialPersistedSession?.paymentKey ?? null);

  const resetCheckoutSession = useCallback(() => {
    clearPersistedSession();
    checkoutIdempotencyKeyRef.current = createIdempotencyKey("checkout");
    paymentIdempotencyKeyRef.current = null;
  }, []);

  const canAutoPoll = useMemo(() => {
    return shouldKeepPolling(paymentState, autoPollCount, MAX_AUTO_POLL_ATTEMPTS);
  }, [autoPollCount, paymentState]);

  const persistSession = useCallback((overrides?: Partial<PersistedPaymentSession>) => {
    writePersistedSession({
      orderId: createdOrderId ?? undefined,
      paymentMethod,
      paymentPhone,
      checkoutKey: checkoutIdempotencyKeyRef.current,
      paymentKey: paymentIdempotencyKeyRef.current ?? undefined,
      shipmentData: shipmentData ?? undefined,
      pollAttempts: autoPollCount,
      updatedAt: Date.now(),
      ...overrides,
    });
  }, [autoPollCount, createdOrderId, paymentMethod, paymentPhone, shipmentData]);

  const checkPaymentStatus = useCallback(async (countAsAutoPoll: boolean) => {
    if (!createdOrderId || statusCheckInFlightRef.current) return;

    try {
      statusCheckInFlightRef.current = true;
      setIsCheckingStatus(true);
      const payment = await paymentApi.getPaymentStatusForOrder(createdOrderId);
      if (!payment) {
        if (countAsAutoPoll) {
          setAutoPollCount((current) => {
            const next = current + 1;
            persistSession({ pollAttempts: next });
            return next;
          });
        }
        return;
      }

      if (payment.provider === "MPESA_C2B" && payment.c2b_payment_reference) {
        setC2bInstructions({
          paybillNumber: payment.c2b_paybill_number ?? "",
          accountReference: payment.c2b_payment_reference,
          amount: payment.c2b_amount ?? payment.amount,
        });
      }

      if (payment.status === "SUCCESS" || payment.status === "COMPLETED") {
        setPaymentState("PAYMENT_SUCCESS");
        resetCheckoutSession();
        dispatch(clearCart());
        navigate(`/order-success/${createdOrderId}`, {
          state: { paymentMethod, paymentStatus: payment.status, payment },
        });
        return;
      }

      const nextState = paymentStatusToCheckoutState(payment.status as CheckoutPaymentStatus);
      setPaymentState(nextState);
      if (nextState === "PAYMENT_UNKNOWN") {
        setPaymentError("We are verifying your payment. Please do not initiate another payment.");
      } else if (nextState === "PAYMENT_FAILED") {
        setPaymentError("The payment was not completed. You can retry without placing a duplicate order.");
        paymentIdempotencyKeyRef.current = null;
      } else {
        setPaymentError(null);
      }

      if (countAsAutoPoll) {
        setAutoPollCount((current) => {
          const next = current + 1;
          persistSession({ pollAttempts: next });
          return next;
        });
      }
    } catch {
      // Keep the current UI state while provider status is unavailable.
    } finally {
      statusCheckInFlightRef.current = false;
      setIsCheckingStatus(false);
    }
  }, [createdOrderId, dispatch, navigate, paymentMethod, persistSession, resetCheckoutSession]);

  useEffect(() => {
    let cancelled = false;

    const loadPricing = async () => {
      if (cart.length === 0) {
        setPricing(null);
        return;
      }

      try {
        setPricingLoading(true);
        setPricingError(null);
        const quote = await orderApi.quoteCheckout({
          cartItems: cart.map((item) => ({
            product_id: item.id,
            quantity: item.quantity,
          })),
        });
        if (!cancelled) setPricing(quote);
      } catch {
        if (!cancelled) {
          setPricing(null);
          setPricingError("Unable to calculate current checkout prices");
        }
      } finally {
        if (!cancelled) setPricingLoading(false);
      }
    };

    void loadPricing();
    return () => {
      cancelled = true;
    };
  }, [cart]);

  useEffect(() => {
    if (!createdOrderId || step !== "payment" || !canAutoPoll) return;

    const initialPollId = window.setTimeout(() => void checkPaymentStatus(true), 0);
    const intervalId = window.setInterval(() => void checkPaymentStatus(true), POLL_INTERVAL_MS);
    return () => {
      window.clearTimeout(initialPollId);
      window.clearInterval(intervalId);
    };
  }, [canAutoPoll, checkPaymentStatus, createdOrderId, step]);

  useEffect(() => {
    if (step === "payment" && createdOrderId) {
      persistSession();
      return;
    }

    if (!createdOrderId && (step === "details" || step === "confirm")) {
      persistSession({
        orderId: undefined,
        paymentMethod,
        paymentPhone,
        shipmentData: shipmentData ?? undefined,
      });
    }
  }, [persistSession, createdOrderId, step, paymentMethod, paymentPhone, shipmentData]);

  // ==============================
  // PLACE ORDER
  // ==============================
  const handlePlaceOrder = async () => {
    if (placeOrderInFlightRef.current || loading) return;

    try {
      placeOrderInFlightRef.current = true;
      setLoading(true);
      setPaymentError(null);

      if (!shipmentData) {
        alert("Missing shipping details");
        return;
      }

      const normalizedPhone = shipmentData.phone.trim();
      setPaymentPhone(normalizedPhone);

      // Persist before the request so retries/reloads reuse the exact same checkout key.
      persistSession({
        orderId: undefined,
        paymentMethod,
        paymentPhone: normalizedPhone,
        shipmentData,
        pollAttempts: autoPollCount,
      });

      const response = await orderApi.placeOrder({
        shipping_address: shipmentData.address,
        phone: normalizedPhone,
        customer_name: shipmentData.customer_name,
        customer_email: shipmentData.customer_email,
        city: shipmentData.city,
        payment_method: paymentMethod === "COD" ? "COD" : paymentMethod,

        cartItems: cart.map((item) => ({
          product_id: item.id,
          quantity: item.quantity,
        })),
      }, {
        idempotencyKey: checkoutIdempotencyKeyRef.current,
      });

      const order = response?.data;

      if (!response?.success || !order?.id) {
        throw new Error("Order was not confirmed by the server");
      }

      setCreatedOrderId(order.id);

      if (paymentMethod === "COD") {
        resetCheckoutSession();
        dispatch(clearCart());
        navigate(`/order-success/${order.id}`, { state: { order, paymentMethod: "COD", paymentStatus: "PENDING" } });
        return;
      }

      setAutoPollCount(0);
      setPaymentState("PAYMENT_PENDING");
      setStep("payment");
      paymentIdempotencyKeyRef.current = createIdempotencyKey("payment", order.id);
      writePersistedSession({
        orderId: order.id,
        paymentMethod,
        paymentPhone: normalizedPhone,
        checkoutKey: checkoutIdempotencyKeyRef.current,
        paymentKey: paymentIdempotencyKeyRef.current,
        shipmentData,
        pollAttempts: 0,
        updatedAt: Date.now(),
      });
    } catch (error) {
      console.error(error);
      setPaymentError("Checkout request could not be confirmed. Retry to recover the same order safely.");
      alert("Checkout failed");
    } finally {
      setLoading(false);
      placeOrderInFlightRef.current = false;
    }
  };

  const handlePayment = async () => {
    if (!createdOrderId || loading || paymentInFlightRef.current) return;
    if (paymentMethod === "COD") return;

    const normalizedPaymentPhone = paymentPhone.trim();
    if (paymentMethod === "MPESA" && !normalizedPaymentPhone) {
      setPaymentState("PAYMENT_FAILED");
      setPaymentError("Enter the M-Pesa phone number to continue.");
      return;
    }

    try {
      paymentInFlightRef.current = true;
      setLoading(true);
      setPaymentError(null);
      setPaymentState("PAYMENT_PROCESSING");
      if (shouldRotateRetryPaymentKey(Boolean(paymentIdempotencyKeyRef.current), paymentState)) {
        paymentIdempotencyKeyRef.current = createIdempotencyKey("payment", createdOrderId);
      }

      const payment = await paymentApi.createPayment(createdOrderId, {
        provider: paymentMethod,
        phone: normalizedPaymentPhone,
      }, {
        idempotencyKey: paymentIdempotencyKeyRef.current ?? undefined,
      });

      if (payment.provider === "MPESA_C2B" && payment.c2b_payment_reference) {
        setC2bInstructions({
          paybillNumber: payment.c2b_paybill_number ?? "",
          accountReference: payment.c2b_payment_reference,
          amount: payment.c2b_amount ?? payment.amount,
        });
      }

      if (payment.status === "SUCCESS" || payment.status === "COMPLETED") {
        setPaymentState("PAYMENT_SUCCESS");
        resetCheckoutSession();
        dispatch(clearCart());
        navigate(`/order-success/${createdOrderId}`, {
          state: { paymentMethod, paymentStatus: payment.status, payment },
        });
        return;
      }

      setAutoPollCount(0);
      setPaymentState("PAYMENT_PENDING");
      persistSession({ paymentPhone: normalizedPaymentPhone, pollAttempts: 0 });
    } catch (error: unknown) {
      const requestError = error as {
        code?: string;
        response?: { status?: number };
        message?: string;
      };
      const status = requestError.response?.status;
      const isAmbiguousNetworkError =
        !requestError.response ||
        status === 502 ||
        status === 503 ||
        status === 504 ||
        requestError.code === "ECONNABORTED";

      if (isAmbiguousNetworkError) {
        setPaymentState("PAYMENT_UNKNOWN");
        setPaymentError("We are verifying your payment. Please do not initiate another payment.");
        // Preserve the original payment key so retry/polling reuses the same attempt.
        persistSession({ paymentPhone: normalizedPaymentPhone, pollAttempts: 0 });
        persistSession({ paymentPhone: normalizedPaymentPhone, pollAttempts: 0 });
      } else {
        setPaymentState("PAYMENT_FAILED");
        setPaymentError(requestError.message ?? "Payment initiation failed");
        paymentIdempotencyKeyRef.current = null;
      }
    } finally {
      setLoading(false);
      paymentInFlightRef.current = false;
    }
  };

  if (cart.length === 0 && step !== "payment") {
    return <p className="p-6">Your cart is empty</p>;
  }

  return (
    <div className="max-w-5xl mx-auto p-6">
      <BackButton />
      <h1 className="text-2xl font-bold mb-6">Checkout</h1>

      {/* ===================== */}
      {/* STEPS */}
      {/* ===================== */}
      <div className="flex gap-6 border-b mb-6">
        <button
          onClick={() => setStep("review")}
          className={step === "review" ? "font-bold" : ""}
        >
          1. Review
        </button>

        <button
          onClick={() => setStep("details")}
          className={step === "details" ? "font-bold" : ""}
        >
          2. Details
        </button>

        <button
          onClick={() => {
            if (!shipmentData) {
              alert("Fill shipping details first");
              return;
            }
            setStep("confirm");
          }}
          className={step === "confirm" ? "font-bold" : ""}
        >
          3. Confirm
        </button>

        {createdOrderId && (
          <button
            onClick={() => setStep("payment")}
            className={step === "payment" ? "font-bold" : ""}
          >
            4. Payment
          </button>
        )}
      </div>

      {/* ===================== */}
      {/* REVIEW */}
      {/* ===================== */}
      {step === "review" && (
        <div className="space-y-4">
          {cart.map((item) => {
            const pricedItem = pricing?.items.find(
              (priced) => priced.product_id === item.id,
            );

            return (
              <div key={item.id} className="flex justify-between border p-4">
                <div>
                  <h2>{item.name}</h2>
                  <p>Qty: {item.quantity}</p>
                </div>
                <div>
                  {pricedItem
                    ? `KES ${pricedItem.total.toLocaleString()}`
                    : pricingLoading
                      ? "Calculating..."
                      : "Unavailable"}
                </div>
              </div>
            );
          })}

          <button
            onClick={() => setStep("details")}
            className="bg-black text-white px-4 py-2 rounded"
          >
            Continue
          </button>
        </div>
      )}

      {/* ===================== */}
      {/* DETAILS */}
      {/* ===================== */}
      {step === "details" && (
        <div className="space-y-4">
          <h2 className="text-lg font-semibold">Shipping Details</h2>

          <ShipmentForm
            onSubmit={(data) => {
              setShipmentData(data);
              setPaymentPhone(data.phone.trim());
              setStep("confirm");
            }}
            loading={loading}
          />
        </div>
      )}

      {/* ===================== */}
      {/* CONFIRM */}
      {/* ===================== */}
      {step === "confirm" && (
        <div className="border p-4 space-y-3">
          <h2 className="text-lg font-semibold">Order Summary</h2>

          {pricingError && <p className="text-red-600">{pricingError}</p>}
          {pricingLoading && <p>Calculating current prices...</p>}

          {pricing && (
            <>
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>KES {pricing.subtotal.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span>Discount</span>
                <span>- KES {pricing.discount.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span>Tax</span>
                <span>KES {pricing.tax.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span>Shipping</span>
                <span>KES {pricing.shipping.toLocaleString()}</span>
              </div>
              <div className="flex justify-between font-bold text-lg">
                <span>Total</span>
                <span>KES {pricing.total.toLocaleString()}</span>
              </div>
            </>
          )}

          <div className="space-y-3">
            <p className="text-sm font-semibold">Payment Method</p>
            <div className="grid gap-2 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => setPaymentMethod("MPESA")}
                className={`border px-3 py-2 ${paymentMethod === "MPESA" ? "border-green-600 font-bold" : ""}`}
              >
                M-Pesa
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod("MPESA_C2B")}
                className={`border px-3 py-2 ${paymentMethod === "MPESA_C2B" ? "border-green-600 font-bold" : ""}`}
              >
                M-Pesa Paybill
              </button>
              <button
                type="button"
                disabled
                className="border px-3 py-2 text-gray-400 cursor-not-allowed"
              >
                Card (not configured)
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod("COD")}
                className={`border px-3 py-2 ${paymentMethod === "COD" ? "border-green-600 font-bold" : ""}`}
              >
                Cash on Delivery
              </button>
            </div>
          </div>

          <PlaceOrderButton
            onClick={handlePlaceOrder}
            loading={loading}
            disabled={loading || pricingLoading || !pricing}
          />
        </div>
      )}

      {step === "payment" && (
        <div className="border p-4 space-y-4">
          <h2 className="text-lg font-semibold">Complete Payment</h2>
          <p>Order #{createdOrderId} was created successfully.</p>

          {paymentMethod === "MPESA_C2B" && (
            <div className="border border-green-700 p-4 text-sm space-y-2">
              <p className="font-semibold">Paybill payment instructions</p>
              {c2bInstructions ? (
                <>
                  <p>Paybill Number: <strong>{c2bInstructions.paybillNumber}</strong></p>
                  <p>Account Number: <strong>{c2bInstructions.accountReference}</strong></p>
                  <p>Amount: <strong>KSh {c2bInstructions.amount.toLocaleString()}</strong></p>
                  <ol className="list-decimal pl-5 space-y-1">
                    <li>Open M-Pesa.</li>
                    <li>Select Lipa na M-Pesa.</li>
                    <li>Select Pay Bill.</li>
                    <li>Enter the MarketHub Paybill number above.</li>
                    <li>Enter the account/reference number above.</li>
                    <li>Enter the exact order amount above.</li>
                    <li>Enter your M-Pesa PIN and confirm.</li>
                  </ol>
                  <p className="font-medium">
                    Your payment will be confirmed automatically once Safaricom notifies MarketHub.
                  </p>
                </>
              ) : (
                <p>Select "Create Paybill Payment" below to generate the account reference from the backend.</p>
              )}
            </div>
          )}

          {paymentMethod === "MPESA" && (
            <label className="block text-sm text-gray-700">
              <span className="font-medium">M-Pesa phone</span>
              <input
                type="tel"
                value={paymentPhone}
                onChange={(event) => setPaymentPhone(event.target.value)}
                placeholder="07XXXXXXXX or 2547XXXXXXXX"
                className="mt-1 w-full border rounded-md px-3 py-2"
              />
            </label>
          )}

          {paymentError && <p className="text-red-600">{paymentError}</p>}
          {paymentState === "PAYMENT_PENDING" && paymentMethod === "MPESA_C2B" && (
            <p className="text-amber-700">Payment pending. Waiting for confirmation from Safaricom.</p>
          )}
          {paymentState === "PAYMENT_PENDING" && paymentMethod !== "MPESA_C2B" && (
            <p className="text-amber-700">Waiting for a payment provider response.</p>
          )}
          {paymentState === "PAYMENT_UNKNOWN" && (
            <p className="text-amber-700">We are verifying your payment. Please do not initiate another payment.</p>
          )}
          {!canAutoPoll && paymentState !== "PAYMENT_SUCCESS" && (
            <p className="text-sm text-gray-600">
              Automatic payment checks are paused after {MAX_AUTO_POLL_ATTEMPTS} attempts. Use manual status checks below.
            </p>
          )}

          <button
            type="button"
            onClick={() => void checkPaymentStatus(false)}
            disabled={isCheckingStatus || loading}
            className="w-full py-3 rounded-md border border-gray-300 text-gray-800 disabled:bg-gray-100"
          >
            {isCheckingStatus ? "Checking Status..." : "Check Payment Status"}
          </button>

          <button
            type="button"
            onClick={handlePayment}
            disabled={
              loading
              || paymentState === "PAYMENT_PROCESSING"
              || isCheckingStatus
              || (paymentMethod === "MPESA_C2B" && Boolean(c2bInstructions))
              || (paymentState === "PAYMENT_UNKNOWN" && paymentMethod === "MPESA_C2B")
            }
            className="w-full py-3 rounded-md bg-green-600 text-white disabled:bg-gray-400"
          >
            {loading
              ? "Processing Payment..."
              : paymentMethod === "MPESA_C2B"
                ? "Create Paybill Payment"
                : "Retry / Initiate Payment"}
          </button>
        </div>
      )}
    </div>
  );
};

export default Checkout;
