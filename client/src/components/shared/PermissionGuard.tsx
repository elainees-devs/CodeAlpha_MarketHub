import type { ReactNode } from "react";
import { useAppSelector } from "../../app/hooks";

interface PermissionGuardProps {
  permissions: string[];
  mode?: "any" | "all";
  fallback?: ReactNode;
  children: ReactNode;
}

const PermissionGuard = ({
  permissions,
  mode = "any",
  fallback = null,
  children,
}: PermissionGuardProps) => {
  const available = useAppSelector((state) => state.permissions.permissions);
  const allowed = mode === "all"
    ? permissions.every((permission) => available.includes(permission))
    : permissions.some((permission) => available.includes(permission));

  return allowed ? <>{children}</> : <>{fallback}</>;
};

export default PermissionGuard;
