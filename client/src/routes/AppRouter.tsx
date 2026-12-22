import React from "react";
import { Routes, Route } from "react-router-dom";

import Home from "../pages/Home";
import ProductsPage from "../pages/Products";
import Register from "../pages/auth/Register";
import Login from "../pages/auth/Login";
import Cart from "../pages/Cart";
import Checkout from "../pages/Checkout";
import OrderSuccess from "../pages/OrderSuccess";
import ProtectedRoute from "./ProtectedRoute";
import NotFound from "../pages/NotFound";
import C2bReconciliation from "../pages/C2bReconciliation";

const AppRoutes: React.FC = () => {
  return (
    <Routes>
      {/* PUBLIC ROUTES */}
      <Route path="/" element={<Home />} />
      <Route path="/cart" element={<Cart />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/products" element={<ProductsPage />} />

      {/* PROTECTED ROUTES */}
      <Route
        path="/checkout"
        element={
          <ProtectedRoute>
            <Checkout />
          </ProtectedRoute>
        }
      />

      <Route
        path="/admin/c2b-reconciliation"
        element={
          <ProtectedRoute permissions={["VIEW_PAYMENTS", "PROCESS_PAYMENT"]} mode="all">
            <C2bReconciliation />
          </ProtectedRoute>
        }
      />

      <Route
        path="/order-success/:id"
        element={
          <ProtectedRoute permissions={["READ_ORDER"]}>
            <OrderSuccess />
          </ProtectedRoute>
        }
      />

      {/* 404 ROUTE */}
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
};

export default AppRoutes;
