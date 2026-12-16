import { apiClient } from "./apiClient";

// ==============================
// TYPES
// ==============================

export type RegisterPayload = {
  name: string;
  email: string;
  password: string;
};

export type LoginPayload = {
  email: string;
  password: string;
};


export type AuthUser = {
  id: number | string;
  name: string;
  email: string;
  roles?: Array<{ id: number; name: string }>;
};

export type ChangePasswordPayload = {
  new_password: string;
};

// ==============================
// AUTH API CLASS
// ==============================

class AuthApi {
  // REGISTER
  async register(data: RegisterPayload) {
    const res = await apiClient.post("/auth/register", data);
    return res.data;
  }

  // LOGIN
  async login(data: LoginPayload) {
    const res = await apiClient.post("/auth/login", data);
    const payload = res.data?.data ?? res.data;
    const user = payload.user as AuthUser;
    const token = payload.token as string;
    const refreshToken = (payload.refreshToken ?? payload.refresh_token ?? null) as string | null;

    if (token) localStorage.setItem("access_token", token);
    if (refreshToken) localStorage.setItem("refresh_token", refreshToken);

    return { user, token, refreshToken };
  }

  // GET CURRENT USER
  async getMe(): Promise<AuthUser> {
    const res = await apiClient.get("/auth/me");
    return res.data?.data?.user ?? res.data?.user;
  }

  // CHANGE PASSWORD
  async changePassword(data: ChangePasswordPayload) {
    const res = await apiClient.patch("/auth/change-password", data);
    return res.data;
  }

  // VERIFY TOKEN
  async verifyToken(token: string) {
    const res = await apiClient.post("/auth/verify", { token });
    return res.data;
  }

  // REFRESH TOKEN
  async refreshToken() {
    const refreshToken = localStorage.getItem("refresh_token");
    const accessToken = localStorage.getItem("access_token");

    const res = await apiClient.post("/auth/refresh", { refreshToken }, {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
    });

    const payload = res.data?.data ?? res.data;
    const token = payload.token ?? payload.accessToken;
    const nextRefreshToken = payload.refreshToken ?? payload.refresh_token ?? refreshToken;

    if (token) localStorage.setItem("access_token", token);
    if (nextRefreshToken) localStorage.setItem("refresh_token", nextRefreshToken);

    return { user: payload.user as AuthUser | undefined, token, refreshToken: nextRefreshToken };
  }

  // LOGOUT
  async logout() {
    try {
      await apiClient.post("/auth/logout");
    } finally {
      localStorage.removeItem("access_token");
      localStorage.removeItem("refresh_token");
      localStorage.removeItem("user");
    }
  }
}

// ==============================
// EXPORT SINGLE INSTANCE
// ==============================

export const authApi = new AuthApi();