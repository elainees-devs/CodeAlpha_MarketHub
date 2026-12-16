import { useEffect } from "react";
import { useAppDispatch, useAppSelector } from "../../app/hooks";
import { pushNotification, removeNotification } from "../../features/notification/notificationSlice";

const NotificationProvider = () => {
  const dispatch = useAppDispatch();
  const items = useAppSelector((state) => state.notifications.items);

  useEffect(() => {
    const handlePermissionDenied = (event: Event) => {
      const customEvent = event as CustomEvent<{ message?: string }>;
      dispatch(pushNotification({
        type: "error",
        message: customEvent.detail?.message || "Access denied",
      }));
    };

    window.addEventListener("permission-denied", handlePermissionDenied);
    return () => window.removeEventListener("permission-denied", handlePermissionDenied);
  }, [dispatch]);

  useEffect(() => {
    if (items.length === 0) return;
    const timers = items.map((item) => window.setTimeout(() => {
      dispatch(removeNotification(item.id));
    }, 5000));
    return () => timers.forEach(window.clearTimeout);
  }, [dispatch, items]);

  if (items.length === 0) return null;

  return (
    <div className="fixed right-4 top-20 z-[100] flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2">
      {items.map((item) => (
        <div
          key={item.id}
          role="alert"
          className={`border px-4 py-3 text-sm shadow-lg ${item.type === "error" ? "border-red-300 bg-red-50 text-red-800" : item.type === "success" ? "border-green-300 bg-green-50 text-green-800" : "border-slate-300 bg-white text-slate-800"}`}
        >
          {item.message}
        </div>
      ))}
    </div>
  );
};

export default NotificationProvider;
