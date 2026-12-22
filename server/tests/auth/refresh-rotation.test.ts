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
    const storedHashes = new Set([hashRefreshToken(originalRefreshToken)]);
    const deleteMany = jest.fn(async ({ where }: any) => {
      const existed =
        where.user_id === userId && storedHashes.delete(where.token);
      return { count: existed ? 1 : 0 };
    });
    const create = jest.fn(async ({ data }: any) => {
      storedHashes.add(data.token);
      return data;
    });
    const transaction = {
      refresh_tokens: { deleteMany, create },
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
    expect(deleteMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        token: hashRefreshToken(originalRefreshToken),
        user_id: userId,
      }),
    });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        token: hashRefreshToken(rotated.refreshToken),
        user_id: userId,
      }),
    });
    expect(create.mock.calls[0][0].data.token).not.toBe(rotated.refreshToken);

    await expect(authService.refreshToken(originalRefreshToken)).rejects.toMatchObject({
      statusCode: 401,
      message: "Refresh token has been revoked or already used",
    });
    expect(storedHashes.has(hashRefreshToken(rotated.refreshToken))).toBe(true);
  });
});
