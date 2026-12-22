import axios from "axios";
import type {
  AxiosError,
  InternalAxiosRequestConfig,
  AxiosResponse,
} from "axios";

//Base URL from Vite env
const baseURL = import.meta.env.VITE_API_URL;

// ==============================
// Create Axios instance
// ==============================
export const apiClient = axios.create({
  baseURL,
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
});

// ==============================
// REQUEST INTERCEPTOR
// ==============================
apiClient.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    const token = localStorage.getItem("access_token");

    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    return config;
  },
  (error: AxiosError) => Promise.reject(error)
);

// ==============================
// RESPONSE INTERCEPTOR
// ==============================

type FailedRequest = InternalAxiosRequestConfig & {
  _retry?: boolean;
};

let refreshPromise: Promise<string> | null = null;

const refreshAccessToken = async (): Promise<string> => {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    const refreshToken = localStorage.getItem("refresh_token");
    if (!refreshToken) throw new Error("No refresh token");

    const response = await axios.post<{
      data?: { token: string; refreshToken: string };
      token?: string;
      refreshToken?: string;
    }>(`${baseURL}/auth/refresh`, { refreshToken });
    const accessToken = response.data.data?.token ?? response.data.token ?? "";
    const nextRefreshToken =
      response.data.data?.refreshToken ?? response.data.refreshToken;
    if (!accessToken || !nextRefreshToken) {
      throw new Error("Refresh returned incomplete credentials");
    }
    localStorage.setItem("access_token", accessToken);
    localStorage.setItem("refresh_token", nextRefreshToken);
    return accessToken;
  })();

  try {
    return await refreshPromise;
  } finally {
    refreshPromise = null;
  }
};

apiClient.interceptors.response.use(
  (response: AxiosResponse) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as FailedRequest;

    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;

      try {
        const newAccessToken = await refreshAccessToken();

        if (originalRequest.headers) {
          originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
        }

        return apiClient(originalRequest);
      } catch (err) {
        const refreshError = err as AxiosError;
        const refreshRejected = refreshError.response?.status === 401;

        if (refreshRejected) {
          localStorage.removeItem("access_token");
          localStorage.removeItem("refresh_token");
          window.location.href = "/login";
        }

        return Promise.reject(err);
      }
    }

    if (error.response?.status === 403) {
      window.dispatchEvent(new CustomEvent("permission-denied", {
        detail: error.response.data,
      }));
    }

    return Promise.reject(error);
  }
);