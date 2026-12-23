import React from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAppDispatch, useAppSelector } from "../app/hooks";
import { fetchPermissions } from "../features/auth/permissionSlice";
import { useEffect } from "react";

interface ProtectedRouteProps {
  children: React.ReactNode;
  permissions?: string[];
  mode?: "any" | "all";
}

const ProtectedRoute = ({ children, permissions = [], mode = "any" }: ProtectedRouteProps) => {
  const location = useLocation();

  const dispatch = useAppDispatch();
  const user = useAppSelector((state) => state.auth.user);
  const available = useAppSelector((state) => state.permissions.permissions);
  const permissionLoading = useAppSelector((state) => state.permissions.loading);
  const loadedUserId = useAppSelector((state) => state.permissions.loadedUserId);
  const token = localStorage.getItem("access_token");

  const permissionKey = permissions.join("|");
  useEffect(() => {
    if (user && permissionKey) {
      dispatch(fetchPermissions(Number(user.id)));
    }
  }, [dispatch, user?.id, permissionKey]);

  //Require BOTH redux + token for safety
  if (!user || !token) {
    return (
      <Navigate
        to="/login"
        replace
        state={{
          from: location,
          intent: "checkout",
        }}
      />
    );
  }

  if (permissions.length > 0) {
    if (permissionLoading || loadedUserId !== Number(user.id)) return null;

    const allowed = mode === "all"
      ? permissions.every((permission) => available.includes(permission))
      : permissions.some((permission) => available.includes(permission));
    if (!allowed) return <Navigate to="/" replace />;
  }

  return <>{children}</>;
};

export default ProtectedRoute;