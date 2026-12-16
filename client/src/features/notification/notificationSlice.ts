import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

export type Notification = {
  id: number;
  message: string;
  type: "success" | "error" | "info";
};

export type NotificationState = {
  items: Notification[];
};

const initialState: NotificationState = { items: [] };

const notificationSlice = createSlice({
  name: "notifications",
  initialState,
  reducers: {
    pushNotification(state, action: PayloadAction<Omit<Notification, "id">>) {
      state.items.push({ ...action.payload, id: Date.now() + state.items.length });
      if (state.items.length > 3) state.items.shift();
    },
    removeNotification(state, action: PayloadAction<number>) {
      state.items = state.items.filter((item) => item.id !== action.payload);
    },
  },
});

export const { pushNotification, removeNotification } = notificationSlice.actions;
export default notificationSlice.reducer;
