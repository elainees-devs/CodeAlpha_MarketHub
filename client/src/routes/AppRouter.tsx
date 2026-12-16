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
          <ProtectedRoute permissions={["CREATE_ORDER"]}>
            <Checkout />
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
