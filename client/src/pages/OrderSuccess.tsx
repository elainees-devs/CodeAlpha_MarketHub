import React, { useEffect, useState } from "react";
import { useParams, Link, useLocation, useNavigate } from "react-router-dom";
import { LogOut } from "lucide-react";
import { orderApi, type Order } from "../services/orderService";
import HomeButton from "../components/shared/HomeButton";
import { useAppDispatch } from "../app/hooks";
import { logout } from "../features/auth/authSlice";
import { clearPermissions } from "../features/auth/permissionSlice";
import { paymentApi, type Payment, type PaymentMethod } from "../services/paymentService";

// ==============================
// SAFE NORMALIZER TYPE
// ==============================
type RawOrderItem = {
  id?: number;
  order_id?: number;
  product_id: number;
  quantity: number;
  price: number;
};

// ==============================
// TYPE GUARD
// ==============================
const isOrderItemArray = (data: unknown): data is RawOrderItem[] => {
  return Array.isArray(data);
};

// ==============================
// NORMALIZER
// ==============================
const normalizeOrderItems = (items: unknown): RawOrderItem[] => {
  if (!items) return [];

  if (isOrderItemArray(items)) {
    return items;
  }

  if (typeof items === "object") {
    return [items as RawOrderItem];
  }

  return [];
};

const OrderSuccess: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useAppDispatch();
  const navigationState = location.state as {
    order?: Order;
    paymentMethod?: PaymentMethod;
    paymentStatus?: Payment["status"];
    payment?: Payment;
  } | null;
  const passedOrder = navigationState?.order ?? null;

  const [order, setOrder] = useState<Order | null>(passedOrder);
  const [payment, setPayment] = useState<Payment | null>(navigationState?.payment ?? null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(navigationState?.paymentMethod ?? "COD");
  const [loading, setLoading] = useState<boolean>(!passedOrder);
  const [error, setError] = useState<string | null>(null);

  // ==============================
  // LOGOUT
  // ==============================
  const handleLogout = () => {
    dispatch(logout());
    dispatch(clearPermissions());
    navigate("/login");
  };

  // ==============================
  // FETCH ORDER
  // ==============================
  useEffect(() => {
    if (!id || passedOrder) return;

    const fetchOrder = async () => {
      try {
        setLoading(true);
        const orderId = Number(id);

        if (!orderId || Number.isNaN(orderId)) {
          setError("Invalid order ID");
          return;
        }

        const data = await orderApi.getOrderById(orderId);
        setOrder(data);

        try {
          const paymentData = await paymentApi.getPaymentStatusForOrder(orderId);
          setPayment(paymentData);
          if (paymentData?.provider) {
            setPaymentMethod(paymentData.provider);
          }
        } catch {
          setPayment(null);
        }
      } catch {
        setError("Failed to load order details");
      } finally {
        setLoading(false);
      }
    };

    fetchOrder();
  }, [id]);

  // ==============================
  // GUARDS
  // ==============================
  if (!id) return <p className="p-6 text-red-500">Invalid order ID</p>;
  if (loading) return <p className="p-6">Loading order...</p>;
  if (error) return <p className="p-6 text-red-500">{error}</p>;
  if (!order) return <p className="p-6">Order not found</p>;

  const items = normalizeOrderItems(order.order_items);

  return (
    <div className="min-h-screen flex items-center justify-center p-6 relative">

      {/* LOGOUT LINK (TOP RIGHT) */}
      <button
        onClick={handleLogout}
        className="absolute top-4 right-6 flex items-center gap-2 text-red-600 hover:text-red-700 transition"
      >
        <LogOut size={18} />
        Logout
      </button>

      <div className="w-full max-w-5xl text-center">
        <h1 className={`text-2xl font-bold ${paymentMethod === "COD" || payment?.status === "SUCCESS" || payment?.status === "COMPLETED" ? "text-green-600" : "text-amber-700"}`}>
          {paymentMethod === "COD"
            ? "Order Received"
            : payment?.status === "SUCCESS" || payment?.status === "COMPLETED"
              ? "Payment Successful"
              : "Payment Pending"}
        </h1>

        <p className="mt-2">Order ID: #{order.id}</p>
        <p>Order status: {order.status}</p>
        <p>Payment method: {paymentMethod === "COD" ? "Cash on Delivery" : "M-Pesa"}</p>
        <p>Payment status: {payment?.status ?? "PENDING"}</p>
        {paymentMethod === "COD" && payment?.status !== "SUCCESS" && payment?.status !== "COMPLETED" && (
          <p className="mt-2 text-amber-700">Pay with cash when your order is delivered. Staff will confirm collection.</p>
        )}
        {payment?.transaction_ref && <p>Transaction reference: {payment.transaction_ref}</p>}

        <div className="mt-4 mx-auto max-w-sm space-y-2 text-left">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span>KES {order.subtotal.toLocaleString()}</span>
          </div>
          <div className="flex justify-between">
            <span>Discount</span>
            <span>- KES {order.discount.toLocaleString()}</span>
          </div>
          <div className="flex justify-between">
            <span>Tax</span>
            <span>KES {order.tax.toLocaleString()}</span>
          </div>
          <div className="flex justify-between">
            <span>Shipping</span>
            <span>KES {order.shipping.toLocaleString()}</span>
          </div>
          <div className="flex justify-between font-bold text-lg">
            <span>Total</span>
            <span>KES {order.total.toLocaleString()}</span>
          </div>
        </div>

        <h2 className="mt-4 font-semibold">Items</h2>

        <ul className="mt-2 space-y-2 text-center">
          {items.length === 0 ? (
            <p className="text-gray-500">No items found</p>
          ) : (
            items.map((item) => (
              <li
                key={item.id ?? item.product_id}
                className="border p-3 rounded flex items-center justify-between"
              >
                <div>
                  Product ID: {item.product_id} × {item.quantity} — KES{" "}
                  {item.price.toLocaleString()}
                </div>

                <Link
                  to="/products"
                  className="ml-4 px-3 py-1 bg-blue-600 text-white rounded hover:bg-blue-700 transition"
                >
                  View Products
                </Link>
              </li>
            ))
          )}
        </ul>

        <HomeButton to="/" label="Back to Home" />
      </div>
    </div>
  );
};

export default OrderSuccess;