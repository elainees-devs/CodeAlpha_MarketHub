import React from "react";
import { Provider } from "react-redux";
import AppRoutes from "./routes/AppRouter";
import { store } from "./app/store";
import AuthInitializer from "./components/auth/AuthInitializer";
import NotificationProvider from "./components/shared/NotificationProvider";

const App: React.FC = () => {
  return (
    <Provider store={store}>
      <AuthInitializer>
        <NotificationProvider />
        <AppRoutes />
      </AuthInitializer>
    </Provider>
  );
};

export default App;