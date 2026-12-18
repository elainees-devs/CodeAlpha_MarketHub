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

type Step = "review" | "details" | "confirm";

const Checkout: React.FC = () => {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const cart = useSelector((state: RootState) => state.cart.items);

  const [loading, setLoading] = useState(false);
  const [pricingLoading, setPricingLoading] = useState(false);
  const [pricingError, setPricingError] = useState<string | null>(null);
  const [pricing, setPricing] = useState<CheckoutPricing | null>(null);
  const [step, setStep] = useState<Step>("review");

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

        cartItems: cart.map((item) => ({
          product_id: item.id,
          quantity: item.quantity,
        })),
      });

      const order = response?.data;

      if (!response?.success || !order?.id) {
        throw new Error("Order was not confirmed by the server");
      }

      dispatch(clearCart());
      navigate(`/order-success/${order.id}`, { state: { order } });
    } catch (error) {
      console.error(error);
      alert("Checkout failed");
    } finally {
      setLoading(false);
    }
  };

  if (cart.length === 0) {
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

          <PlaceOrderButton
            onClick={handlePlaceOrder}
            loading={loading}
            disabled={loading || pricingLoading || !pricing}
          />
        </div>
      )}
    </div>
  );
};

export default Checkout;
