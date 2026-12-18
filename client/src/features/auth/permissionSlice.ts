import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import type { AxiosError } from "axios";
import { permissionCache } from "../../services/permissionCache";

export type PermissionState = {
  permissions: string[];
  loading: boolean;
  loadedUserId: number | null;
  error: string | null;
};

const initialState: PermissionState = {
  permissions: [],
  loading: false,
  loadedUserId: null,
  error: null,
};

export const fetchPermissions = createAsyncThunk<string[], number, { rejectValue: string }>(
  "permissions/fetch",
  async (userId, { rejectWithValue }) => {
    try {
      const permissions = await permissionCache.getPermissions(userId);
      return Array.from(permissions);
    } catch (error: unknown) {
      const axiosError = error as AxiosError<{ message?: string }>;
      return rejectWithValue(axiosError.response?.data?.message || "Failed to load permissions");
    }
  }
);

const permissionSlice = createSlice({
  name: "permissions",
  initialState,
  reducers: {
    clearPermissions() {
      permissionCache.invalidate();
      return initialState;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchPermissions.pending, (state) => {
        state.loading = true;
        state.loadedUserId = null;
        state.error = null;
      })
      .addCase(fetchPermissions.fulfilled, (state, action) => {
        state.loading = false;
        state.loadedUserId = action.meta.arg;
        state.permissions = action.payload;
      })
      .addCase(fetchPermissions.rejected, (state, action) => {
        state.loading = false;
        state.loadedUserId = action.meta.arg;
        state.error = action.payload ?? "Failed to load permissions";
      });
  },
});

export const { clearPermissions } = permissionSlice.actions;
export default permissionSlice.reducer;
