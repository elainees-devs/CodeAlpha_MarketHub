import { createAsyncThunk, createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { permissionCache } from "../../services/permissionCache";

export type PermissionState = {
  permissions: string[];
  loading: boolean;
  error: string | null;
};

const initialState: PermissionState = {
  permissions: [],
  loading: false,
  error: null,
};

export const fetchPermissions = createAsyncThunk<string[], number, { rejectValue: string }>(
  "permissions/fetch",
  async (userId, { rejectWithValue }) => {
    try {
      const permissions = await permissionCache.getPermissions(userId);
      return Array.from(permissions);
    } catch (error: any) {
      return rejectWithValue(error?.response?.data?.message || "Failed to load permissions");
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
        state.error = null;
      })
      .addCase(fetchPermissions.fulfilled, (state, action: PayloadAction<string[]>) => {
        state.loading = false;
        state.permissions = action.payload;
      })
      .addCase(fetchPermissions.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload ?? "Failed to load permissions";
      });
  },
});

export const { clearPermissions } = permissionSlice.actions;
export default permissionSlice.reducer;
