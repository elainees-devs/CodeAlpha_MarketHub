import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { clearCart } from "../features/cart/cartSlice";
import type { RootState } from "../app/store";
import { orderApi, type CheckoutPricing } from "../services/orderService";
import ShipmentForm from "../components/checkout/ShipmentForm";
import BackButton from "../components/shared/BackButton";
import PlaceOrderButton from "../components/checkout/PlaceOrderButton";
import type { ShipmentFormData } from "../features/shipment/types";
import { paymentApi, type PaymentMethod } from "../services/paymentService";


type Step = "review" | "details" | "confirm" | "payment";
type PaymentState = "IDLE" | "PAYMENT_PENDING" | "PAYMENT_PROCESSING" | "PAYMENT_SUCCESS" | "PAYMENT_FAILED";

const Checkout: React.FC = () => {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const cart = useSelector((state: RootState) => state.cart.items);

  const [loading, setLoading] = useState(false);
  const [pricingLoading, setPricingLoading] = useState(false);
  const [pricingError, setPricingError] = useState<string | null>(null);
  const [pricing, setPricing] = useState<CheckoutPricing | null>(null);
  const [step, setStep] = useState<Step>("review");
  const [paymentState, setPaymentState] = useState<PaymentState>("IDLE");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("COD");
  const [createdOrderId, setCreatedOrderId] = useState<number | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  const [shipmentData, setShipmentData] = useState<ShipmentFormData | null>(null);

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
    if (!createdOrderId || step !== "payment") return;

    let cancelled = false;
    const pollPayment = async () => {
      try {
        const payment = await paymentApi.getPaymentStatusForOrder(createdOrderId);
        if (cancelled || !payment) return;

        if (payment.status === "SUCCESS" || payment.status === "COMPLETED") {
          setPaymentState("PAYMENT_SUCCESS");
          dispatch(clearCart());
          navigate(`/order-success/${createdOrderId}`, {
            state: { paymentMethod, paymentStatus: payment.status, payment },
          });
        } else if (payment.status === "FAILED" || payment.status === "CANCELLED") {
          setPaymentState("PAYMENT_FAILED");
          setPaymentError("The payment was not completed. You can retry without placing a duplicate order.");
        } else {
          setPaymentState("PAYMENT_PENDING");
        }
      } catch {
        // Keep the current UI state while provider status is unavailable.
      }
    };

    void pollPayment();
    const intervalId = window.setInterval(() => void pollPayment(), 5000);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [createdOrderId, dispatch, navigate, paymentMethod, step]);

  // ==============================
  // PLACE ORDER
  // ==============================
  const handlePlaceOrder = async () => {
    try {
      setLoading(true);

      if (!shipmentData) {
        alert("Missing shipping details");
        return;
      }

      const response = await orderApi.placeOrder({
        shipping_address: shipmentData.address,
        phone: shipmentData.phone,
        customer_name: shipmentData.customer_name,
        customer_email: shipmentData.customer_email,
        city: shipmentData.city,
        payment_method: paymentMethod === "COD" ? "COD" : "MPESA",

        cartItems: cart.map((item) => ({
          product_id: item.id,
          quantity: item.quantity,
        })),
      });

      const order = response?.data;

      if (!response?.success || !order?.id) {
        throw new Error("Order was not confirmed by the server");
      }

      setCreatedOrderId(order.id);

      if (paymentMethod === "COD") {
        dispatch(clearCart());
        navigate(`/order-success/${order.id}`, { state: { order, paymentMethod: "COD", paymentStatus: "PENDING" } });
        return;
      }

      setPaymentState("PAYMENT_PENDING");
      setStep("payment");
    } catch (error) {
      console.error(error);
      alert("Checkout failed");
    } finally {
      setLoading(false);
    }
  };

  const handlePayment = async () => {
    if (!createdOrderId || loading) return;
    if (paymentMethod === "COD") return;

    try {
      setLoading(true);
      setPaymentError(null);
      setPaymentState("PAYMENT_PROCESSING");

      const payment = await paymentApi.createPayment(createdOrderId, {
        provider: paymentMethod,
        phone: shipmentData?.phone,
      });

      if (payment.status === "SUCCESS" || payment.status === "COMPLETED") {
        setPaymentState("PAYMENT_SUCCESS");
        dispatch(clearCart());
        navigate(`/order-success/${createdOrderId}`, {
          state: { paymentMethod, paymentStatus: payment.status, payment },
        });
        return;
      }

      setPaymentState("PAYMENT_PENDING");
    } catch (error: unknown) {
      setPaymentState("PAYMENT_FAILED");
      setPaymentError(error instanceof Error ? error.message : "Payment initiation failed");
    } finally {
      setLoading(false);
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

          {paymentMethod === "MPESA" && (
            <p className="text-sm text-gray-600">
              M-Pesa phone: {shipmentData?.phone || "Not provided"}
            </p>
          )}

          {paymentError && <p className="text-red-600">{paymentError}</p>}
          {paymentState === "PAYMENT_PENDING" && (
            <p className="text-amber-700">Waiting for a payment provider response.</p>
          )}

          <button
            type="button"
            onClick={handlePayment}
            disabled={loading || paymentState === "PAYMENT_PROCESSING"}
            className="w-full py-3 rounded-md bg-green-600 text-white disabled:bg-gray-400"
          >
            {loading ? "Processing Payment..." : "Retry / Initiate Payment"}
          </button>
        </div>
      )}
    </div>
  );
};

export default Checkout;
