import {
  createSlice,
  createAsyncThunk,
  type PayloadAction,
} from "@reduxjs/toolkit";

import type { AxiosError } from "axios";
import type { ApiError, AuthState } from "./types";
import { permissionCache } from "../../services/permissionCache";
import {
  authApi,
  type AuthUser,
  type ChangePasswordPayload,
  type LoginPayload,
  type RegisterPayload,
} from "../../services/authService";

// ==============================
// SAFE LOCALSTORAGE PARSE
// ==============================

const safeParse = <T>(value: string | null): T | null => {
  if (!value || value === "undefined") return null;

  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
};

// ==============================
// RESTORE FROM LOCALSTORAGE
// ==============================

const savedToken = localStorage.getItem("access_token");
const savedRefreshToken = localStorage.getItem("refresh_token");
const savedUser = safeParse<AuthUser>(localStorage.getItem("user"));

// ==============================
// INITIAL STATE
// ==============================

const initialToken = savedToken && savedToken !== "undefined" ? savedToken : null;
const initialState: AuthState = {
  user: savedUser,
  token: initialToken,
  refreshToken: savedRefreshToken && savedRefreshToken !== "undefined" ? savedRefreshToken : null,
  isAuthenticated: Boolean(initialToken),
  loading: false,
  error: null,
};

// ==============================
// LOGIN
// ==============================

export const loginUser = createAsyncThunk<
  { user: AuthUser; accessToken: string; refreshToken: string | null },
  LoginPayload,
  { rejectValue: ApiError }
>("auth/login", async (data, { rejectWithValue }) => {
  try {
    const res = await authApi.login(data);

    return {
      user: res.user,
      accessToken: res.token,
      refreshToken: res.refreshToken,
    };
  } catch (err) {
    const axiosError = err as AxiosError<ApiError>;

    return rejectWithValue({
      message: axiosError.response?.data?.message || "Login failed",
    });
  }
});

// ==============================
// REGISTER
// ==============================

export const registerUser = createAsyncThunk<
  unknown,
  RegisterPayload,
  { rejectValue: ApiError }
>("auth/register", async (data, { rejectWithValue }) => {
  try {
    return await authApi.register(data);
  } catch (err) {
    const axiosError = err as AxiosError<ApiError>;

    return rejectWithValue({
      message: axiosError.response?.data?.message || "Register failed",
    });
  }
});

export const changePassword = createAsyncThunk<
  { message: string },
  ChangePasswordPayload,
  { rejectValue: ApiError }
>("auth/changePassword", async (data, { rejectWithValue }) => {
  try {
    const res = await authApi.changePassword(data);

    return {
      message: res.message || "Password changed successfully",
    };
  } catch (err) {
    const axiosError = err as AxiosError<ApiError>;

    return rejectWithValue({
      message: axiosError.response?.data?.message || "Change password failed",
    });
  }
});

// ==============================
// FETCH CURRENT USER
// ==============================

export const refreshSession = createAsyncThunk<
  { user?: AuthUser; accessToken: string; refreshToken: string | null },
  void,
  { rejectValue: ApiError }
>("auth/refreshSession", async (_, { rejectWithValue }) => {
  try {
    const result = await authApi.refreshToken();
    if (!result.token) throw new Error("Refresh returned no access token");
    return {
      user: result.user,
      accessToken: result.token,
      refreshToken: result.refreshToken,
    };
  } catch (err) {
    const axiosError = err as AxiosError<ApiError>;
    return rejectWithValue({
      message: axiosError.response?.data?.message || "Session refresh failed",
    });
  }
});

export const fetchMe = createAsyncThunk<
  AuthUser,
  void,
  { rejectValue: ApiError }
>("auth/fetchMe", async (_, { rejectWithValue }) => {
  try {
    return await authApi.getMe();
  } catch (err) {
    const axiosError = err as AxiosError<ApiError>;

    return rejectWithValue({
      message: axiosError.response?.data?.message || "Failed to fetch user",
    });
  }
});

// ==============================
// SLICE
// ==============================

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    logout(state) {
      state.user = null;
      state.token = null;
      state.refreshToken = null;
      state.isAuthenticated = false;
      state.error = null;

      permissionCache.invalidate();
      void authApi.logout();
    },

    setUser(state, action: PayloadAction<AuthUser>) {
      state.user = action.payload;
      state.isAuthenticated = Boolean(state.token);
    },
  },

  extraReducers: (builder) => {
    // ================= LOGIN =================
    builder.addCase(loginUser.pending, (state) => {
      state.loading = true;
      state.error = null;
    });

    builder.addCase(loginUser.fulfilled, (state, action) => {
      state.loading = false;
      state.user = action.payload.user;
      state.token = action.payload.accessToken;
      state.refreshToken = action.payload.refreshToken;
      state.isAuthenticated = true;

      localStorage.setItem("access_token", action.payload.accessToken);
      localStorage.setItem("user", JSON.stringify(action.payload.user));
    });

    builder.addCase(loginUser.rejected, (state, action) => {
      state.loading = false;
      state.error = action.payload?.message ?? "Login failed";
    });

    // ================= REGISTER =================
    builder.addCase(registerUser.pending, (state) => {
      state.loading = true;
    });

    builder.addCase(registerUser.fulfilled, (state) => {
      state.loading = false;
    });

    builder.addCase(registerUser.rejected, (state, action) => {
      state.loading = false;
      state.error = action.payload?.message ?? "Register failed";
    });
    // ================= CHANGE PASSWORD =================
    builder.addCase(changePassword.pending, (state) => {
      state.loading = true;
      state.error = null;
    });

    builder.addCase(changePassword.fulfilled, (state) => {
      state.loading = false;
    });

    builder.addCase(changePassword.rejected, (state, action) => {
      state.loading = false;
      state.error = action.payload?.message ?? "Change password failed";
    });

    // ================= FETCH USER =================
    builder.addCase(fetchMe.fulfilled, (state, action) => {
      state.user = action.payload;
      state.isAuthenticated = Boolean(state.token);
      localStorage.setItem("user", JSON.stringify(action.payload));
    });

    builder.addCase(refreshSession.fulfilled, (state, action) => {
      state.token = action.payload.accessToken;
      state.refreshToken = action.payload.refreshToken;
      state.isAuthenticated = true;
      if (action.payload.user) {
        state.user = action.payload.user;
        localStorage.setItem("user", JSON.stringify(action.payload.user));
      }
    });

    builder.addCase(refreshSession.rejected, (state, action) => {
      state.error = action.payload?.message ?? "Session refresh failed";
      state.user = null;
      state.token = null;
      state.refreshToken = null;
      state.isAuthenticated = false;
      permissionCache.invalidate();
      localStorage.removeItem("access_token");
      localStorage.removeItem("refresh_token");
      localStorage.removeItem("user");
    });

    builder.addCase(fetchMe.rejected, (state, action) => {
      state.error = action.payload?.message ?? "Session expired";
      state.user = null;
      state.token = null;
      state.refreshToken = null;
      state.isAuthenticated = false;

      localStorage.removeItem("access_token");
      localStorage.removeItem("user");
    });
  },
});

export const { logout, setUser } = authSlice.actions;
export default authSlice.reducer;
