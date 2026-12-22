import { X } from "lucide-react";
import { useAppDispatch, useAppSelector } from "../../app/hooks";
import { removeNotification } from "../../features/notification/notificationSlice";

const toneStyles = {
  success: "border-green-600 bg-green-50 text-green-900",
  error: "border-red-600 bg-red-50 text-red-900",
  info: "border-blue-600 bg-blue-50 text-blue-900",
};

export const NotificationCenter = () => {
  const dispatch = useAppDispatch();
  const notifications = useAppSelector((state) => state.notifications.items);

  if (notifications.length === 0) return null;

  return (
    <aside
      aria-live="polite"
      aria-label="Notifications"
      className="fixed right-4 top-4 z-50 flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2"
    >
      {notifications.map((notification) => (
        <div
          key={notification.id}
          className={`flex items-start justify-between gap-3 rounded-md border-l-4 px-4 py-3 shadow-lg ${toneStyles[notification.type]}`}
          role="status"
        >
          <span className="text-sm leading-5">{notification.message}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            className="shrink-0 rounded p-1 hover:bg-black/5"
            onClick={() => dispatch(removeNotification(notification.id))}
          >
            <X size={16} />
          </button>
        </div>
      ))}
    </aside>
  );
};
