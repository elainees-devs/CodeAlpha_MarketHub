import { beforeEach, describe, expect, it, vi } from "vitest";
import { authApi } from "./authService";
import { apiClient } from "./apiClient";

type MemoryStore = Record<string, string>;

const createLocalStorageMock = () => {
  const store: MemoryStore = {};
  return {
    getItem: (key: string) => (key in store ? store[key] : null),
    setItem: (key: string, value: string) => {
      store[key] = value;
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      Object.keys(store).forEach((key) => delete store[key]);
    },
  };
};

describe("authApi.refreshToken", () => {
  const localStorageMock = createLocalStorageMock();

  beforeEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, "localStorage", {
      value: localStorageMock,
      configurable: true,
      writable: true,
    });
    localStorage.clear();
  });

  it("updates access and refresh tokens from refresh response", async () => {
    localStorage.setItem("refresh_token", "rt-old");

    vi.spyOn(apiClient, "post").mockResolvedValue({
      data: {
        data: {
          token: "at-new",
          refreshToken: "rt-new",
          user: { id: 1, name: "Elaine", email: "elaine@example.com" },
        },
      },
    });

    const result = await authApi.refreshToken();

    expect(result.token).toBe("at-new");
    expect(result.refreshToken).toBe("rt-new");
    expect(localStorage.getItem("access_token")).toBe("at-new");
    expect(localStorage.getItem("refresh_token")).toBe("rt-new");
  });

  it("keeps existing refresh token when response omits replacement token", async () => {
    localStorage.setItem("refresh_token", "rt-existing");

    vi.spyOn(apiClient, "post").mockResolvedValue({
      data: {
        data: {
          token: "at-only",
        },
      },
    });

    const result = await authApi.refreshToken();

    expect(result.token).toBe("at-only");
    expect(result.refreshToken).toBe("rt-existing");
    expect(localStorage.getItem("refresh_token")).toBe("rt-existing");
  });

  it("throws when no refresh token exists in local storage", async () => {
    await expect(authApi.refreshToken()).rejects.toThrow("No refresh token");
  });
});
