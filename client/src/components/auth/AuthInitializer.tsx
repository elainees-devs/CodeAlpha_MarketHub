import { useEffect, useState, type ReactNode } from "react";
import { useAppDispatch, useAppSelector } from "../../app/hooks";
import { fetchMe, setUser } from "../../features/auth/authSlice";
import { fetchPermissions } from "../../features/auth/permissionSlice";

const AuthInitializer = ({ children }: { children: ReactNode }) => {
  const dispatch = useAppDispatch();
  const user = useAppSelector((state) => state.auth.user);
  const token = useAppSelector((state) => state.auth.token);
  const [initialized, setInitialized] = useState(Boolean(!localStorage.getItem("access_token") || user));

  useEffect(() => {
    const accessToken = localStorage.getItem("access_token");
    if (!accessToken) {
      setInitialized(true);
      return;
    }

    dispatch(fetchMe())
      .unwrap()
      .then((currentUser) => {
        dispatch(setUser(currentUser));
        dispatch(fetchPermissions(Number(currentUser.id)));
      })
      .finally(() => setInitialized(true));
  }, [dispatch]);

  useEffect(() => {
    if (token && user) {
      dispatch(fetchPermissions(Number(user.id)));
    }
  }, [dispatch, token, user?.id]);

  return initialized ? <>{children}</> : null;
};

export default AuthInitializer;
