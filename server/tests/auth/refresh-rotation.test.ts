import { authService } from "../../src/services/auth.service";
import { prisma } from "../../src/utils";
import {
  generateRefreshToken,
  hashRefreshToken,
  verifyRefreshToken,
  verifyToken,
} from "../../src/utils/token";

const accessSecret = "access-secret-for-tests";
const refreshSecret = "refresh-secret-for-tests";
const userId = 42;
const now = new Date();

beforeAll(() => {
  process.env.JWT_SECRET = accessSecret;
  process.env.REFRESH_TOKEN_SECRET = refreshSecret;
  process.env.JWT_EXPIRES_IN = "5m";
  process.env.REFRESH_TOKEN_EXPIRES_IN = "1h";
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("refresh token rotation", () => {
  it("consumes the old token, stores only hashes, and rejects reuse", async () => {
    const originalRefreshToken = generateRefreshToken({
      id: userId,
      email: "user@example.test",
      roles: ["CUSTOMER"],
    });
    const storedRecord = {
      id: 1,
      token: hashRefreshToken(originalRefreshToken),
      user_id: userId,
      expires_at: new Date(Date.now() + 60_000),
      family_id: "family-normal",
      revoked_at: null,
      replaced_by_hash: null,
      reused_at: null,
    };
    const findUnique = jest.fn(async () => storedRecord);
    const updateMany = jest.fn(async () => ({ count: 1 }));
    const update = jest.fn(async ({ data }: any) => {
      Object.assign(storedRecord, data);
      return storedRecord;
    });
    const create = jest.fn(async ({ data }: any) => data);
    const transaction = {
      refresh_tokens: { findUnique, updateMany, update, create },
      users: {
        findUnique: jest.fn().mockResolvedValue({
          id: userId,
          name: "Test User",
          email: "user@example.test",
          password_hash: "hash",
          created_at: now,
          deleted_at: null,
          user_roles: [
            {
              roles: {
                id: 2,
                name: "CUSTOMER",
                description: null,
                created_at: now,
              },
            },
          ],
        }),
      },
    };

    jest.spyOn(prisma, "$transaction").mockImplementation(
      (callback: any) => callback(transaction),
    );

    const rotated = await authService.refreshToken(originalRefreshToken);

    expect(verifyToken(rotated.token)?.id).toBe(userId);
    expect(verifyRefreshToken(rotated.refreshToken)?.id).toBe(userId);
    expect(rotated.refreshToken).not.toBe(originalRefreshToken);
    expect(findUnique).toHaveBeenCalledWith({
      where: { token: hashRefreshToken(originalRefreshToken) },
    });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        token: hashRefreshToken(rotated.refreshToken),
        user_id: userId,
      }),
    });
    expect(create.mock.calls[0][0].data.token).not.toBe(rotated.refreshToken);

    const replay = await authService.refreshToken(originalRefreshToken);
    expect(verifyRefreshToken(replay.refreshToken)?.familyId).toBe("family-normal");
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("rejects expired refresh tokens", async () => {
    const token = generateRefreshToken({ id: userId }, "family-expired");
    jest.spyOn(prisma, "$transaction").mockImplementation(async (callback: any) => callback({
      refresh_tokens: {
        findUnique: jest.fn().mockResolvedValue({
          id: 2,
          token: hashRefreshToken(token),
          expires_at: new Date(Date.now() - 1000),
          family_id: "family-expired",
          revoked_at: null,
          reused_at: null,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      users: { findUnique: jest.fn() },
    }));

    await expect(authService.refreshToken(token)).rejects.toMatchObject({
      statusCode: 401,
      message: "Invalid or expired refresh token",
    });
  });

  it("rejects revoked refresh tokens outside the replay grace", async () => {
    const token = generateRefreshToken({ id: userId }, "family-revoked");
    jest.spyOn(prisma, "$transaction").mockImplementation(async (callback: any) => callback({
      refresh_tokens: {
        findUnique: jest.fn().mockResolvedValue({
          id: 3,
          token: hashRefreshToken(token),
          expires_at: new Date(Date.now() + 60_000),
          family_id: "family-revoked",
          revoked_at: new Date(Date.now() - 120_000),
          reused_at: null,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn(),
      },
      users: { findUnique: jest.fn() },
    }));

    await expect(authService.refreshToken(token)).rejects.toMatchObject({
      statusCode: 401,
      message: "Refresh token reuse detected",
    });
  });

  it("rejects deleted users and revokes the family", async () => {
    const token = generateRefreshToken({ id: userId }, "family-deleted");
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    jest.spyOn(prisma, "$transaction").mockImplementation(async (callback: any) => callback({
      refresh_tokens: {
        findUnique: jest.fn().mockResolvedValue({
          id: 4,
          token: hashRefreshToken(token),
          expires_at: new Date(Date.now() + 60_000),
          family_id: "family-deleted",
          revoked_at: null,
          reused_at: null,
        }),
        updateMany,
        update: jest.fn().mockResolvedValue({ id: 4 }),
        create: jest.fn(),
      },
      users: {
        findUnique: jest.fn().mockResolvedValue({
          id: userId,
          deleted_at: new Date(),
        }),
      },
    }));

    await expect(authService.refreshToken(token)).rejects.toMatchObject({
      statusCode: 401,
      message: "User is no longer active",
    });
    expect(updateMany).toHaveBeenCalled();
  });

  it("rejects refresh tokens with no matching database record", async () => {
    const token = generateRefreshToken({ id: userId }, "family-missing");
    const revokeFamily = jest.fn().mockResolvedValue({ count: 1 });

    jest.spyOn(prisma, "$transaction").mockImplementation(async (callback: any) => callback({
      refresh_tokens: {
        findUnique: jest.fn().mockResolvedValue(null),
        updateMany: revokeFamily,
      },
      users: { findUnique: jest.fn() },
    }));

    await expect(authService.refreshToken(token)).rejects.toMatchObject({
      statusCode: 401,
      message: "Refresh token has been revoked or reused",
    });
    expect(revokeFamily).toHaveBeenCalledWith({
      where: { family_id: "family-missing", revoked_at: null },
      data: expect.objectContaining({ revoked_at: expect.any(Date) }),
    });
  });

  it("treats a missing account as inactive and revokes the family", async () => {
    const token = generateRefreshToken({ id: userId }, "family-inactive");
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });

    jest.spyOn(prisma, "$transaction").mockImplementation(async (callback: any) => callback({
      refresh_tokens: {
        findUnique: jest.fn().mockResolvedValue({
          id: 5,
          token: hashRefreshToken(token),
          expires_at: new Date(Date.now() + 60_000),
          family_id: "family-inactive",
          revoked_at: null,
          reused_at: null,
        }),
        updateMany,
        update: jest.fn().mockResolvedValue({ id: 5 }),
        create: jest.fn(),
      },
      users: { findUnique: jest.fn().mockResolvedValue(null) },
    }));

    await expect(authService.refreshToken(token)).rejects.toMatchObject({
      statusCode: 401,
      message: "User is no longer active",
    });
    expect(updateMany).toHaveBeenCalled();
  });

  it("allows simultaneous refresh replay within the recovery grace", async () => {
    const token = generateRefreshToken({ id: userId }, "family-concurrent");
    const revokedAt = new Date();
    let concurrentRecord: {
      id: number;
      token: string;
      user_id: number;
      expires_at: Date;
      family_id: string;
      revoked_at: Date | null;
      replaced_by_hash: string | null;
      reused_at: Date | null;
    } = {
      id: 6,
      token: hashRefreshToken(token),
      user_id: userId,
      expires_at: new Date(Date.now() + 60_000),
      family_id: "family-concurrent",
      revoked_at: null,
      replaced_by_hash: null,
      reused_at: null,
    };
    const updateMany = jest.fn(async () => {
      concurrentRecord = { ...concurrentRecord, revoked_at: revokedAt } as typeof concurrentRecord;
      return { count: 1 };
    });

    const transaction = {
      refresh_tokens: {
        findUnique: jest.fn(async ({ id }: any) =>
          id ? concurrentRecord : concurrentRecord
        ),
        updateMany,
        update: jest.fn(async ({ data }: any) => {
          concurrentRecord = { ...concurrentRecord, ...data };
          return concurrentRecord;
        }),
        create: jest.fn(async ({ data }: any) => data),
      },
      users: {
        findUnique: jest.fn().mockResolvedValue({
          id: userId,
          name: "Test User",
          email: "user@example.test",
          created_at: now,
          deleted_at: null,
          user_roles: [{ roles: { id: 2, name: "CUSTOMER", created_at: now } }],
        }),
      },
    };

    jest.spyOn(prisma, "$transaction").mockImplementation(
      async (callback: any) => callback(transaction),
    );

    const results = await Promise.all([
      authService.refreshToken(token),
      authService.refreshToken(token),
    ]);

    expect(results).toHaveLength(2);
    expect(results[0].refreshToken).toBeTruthy();
    expect(results[1].refreshToken).toBeTruthy();
  });

  it("detects a refresh replay after the grace period", async () => {
    const token = generateRefreshToken({ id: userId }, "family-replay-expired");
    jest.spyOn(prisma, "$transaction").mockImplementation(async (callback: any) => callback({
      refresh_tokens: {
        findUnique: jest.fn().mockResolvedValue({
          id: 7,
          token: hashRefreshToken(token),
          expires_at: new Date(Date.now() + 60_000),
          family_id: "family-replay-expired",
          revoked_at: new Date(Date.now() - 31_000),
          reused_at: null,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn(),
      },
      users: { findUnique: jest.fn() },
    }));

    await expect(authService.refreshToken(token)).rejects.toMatchObject({
      statusCode: 401,
      message: "Refresh token reuse detected",
    });
  });
});
