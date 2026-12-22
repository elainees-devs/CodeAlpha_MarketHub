import React, { useEffect } from "react";
import { Provider, useDispatch } from "react-redux";
import AppRoutes from "./routes/AppRouter";
import { store } from "./app/store";
import type { AppDispatch } from "./app/store";
import { refreshSession } from "./features/auth/authSlice";
import { NotificationCenter } from "./components/shared/NotificationCenter";

const AppInitializer: React.FC = () => {
  const dispatch = useDispatch<AppDispatch>();

  useEffect(() => {
    const accessToken = localStorage.getItem("access_token");
    const refreshToken = localStorage.getItem("refresh_token");
    if (accessToken && refreshToken) {
      void dispatch(refreshSession());
    }
  }, [dispatch]);

  return (
    <>
      <NotificationCenter />
      <AppRoutes />
    </>
  );
};

const App: React.FC = () => {
  return (
    <Provider store={store}>
      <AppInitializer />
    </Provider>
  );
};

export default App;