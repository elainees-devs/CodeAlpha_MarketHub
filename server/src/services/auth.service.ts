import {
  ApiError,
  generateRefreshToken,
  generateToken,
  hashRefreshToken,
  prisma,
  verifyRefreshToken,
} from "../utils";
import bcrypt from "bcryptjs";
import { randomUUID } from "crypto";
import {
  RegisterInput,
  LoginInput,
  ChangePasswordInput,
  UserResponse,
} from "../schemas";
import { mapAuthUserResponse, AuthEntity } from "../mappers";

class AuthService {
  /**
   * Prisma include object to traverse the join table:
   * users -> user_roles -> roles
   */
  private userInclude = {
    user_roles: {
      include: {
        roles: true,
      },
    },
  };

  // =====================================================
  // REGISTER USER
  // =====================================================
  async register(data: RegisterInput): Promise<UserResponse> {
    const existing = await prisma.users.findUnique({
      where: { email: data.email },
    });

    if (existing) {
      throw new ApiError(400, "Email already in use");
    }

    const hashed = await bcrypt.hash(data.password, 10);

    const user = await prisma.users.create({
      data: {
        name: data.name,
        email: data.email,
        password_hash: hashed,
        user_roles: {
          create: [
            {
              role_id: 2, // CUSTOMER role (ID: 2 from database)
            },
          ],
        },
      },
      include: this.userInclude, // Include nested roles after creation
    });

    return mapAuthUserResponse(user as unknown as AuthEntity);
  }

  // =====================================================
  // LOGIN USER
  // =====================================================
  async login(data: LoginInput) {
    const user = await prisma.users.findUnique({
      where: { email: data.email },
      include: {
        user_roles: {
          include: {
            roles: true,
          },
        },
      },
    });

    if (!user) {
      throw new ApiError(401, "Invalid credentials");
    }

    // Check if account is deleted
    if (user.deleted_at !== null) {
      throw new ApiError(401, "Invalid credentials");
    }

    const isValid = await bcrypt.compare(data.password, user.password_hash);

    if (!isValid) {
      throw new ApiError(401, "Invalid credentials");
    }
    const roles = user.user_roles.map((ur) => ur.roles.name);
    const token = generateToken({
      id: user.id,
      email: user.email,
      roles,
    });
    const refreshFamilyId = randomUUID();
    const refreshToken = generateRefreshToken({
      id: user.id,
      email: user.email,
      roles,
    }, refreshFamilyId);
    const decodedRefreshToken = verifyRefreshToken(refreshToken);

    if (!decodedRefreshToken?.exp) {
      throw new ApiError(500, "Unable to create refresh token");
    }

    await prisma.refresh_tokens.create({
      data: {
        token: hashRefreshToken(refreshToken),
        user_id: user.id,
        expires_at: new Date(decodedRefreshToken.exp * 1000),
        family_id: refreshFamilyId,
      },
    });

    return {
      user: mapAuthUserResponse(user as unknown as AuthEntity),
      token,
      refreshToken,
    };
  }
  // =====================================================
  // CHANGE PASSWORD
  // =====================================================
 async changePassword(
  user_id: number,
  data: ChangePasswordInput,
): Promise<void> {
  const user = await prisma.users.findUnique({
    where: { id: user_id },
  });

  if (!user) {
    throw new ApiError(404, "User not found");
  }

  // Check if account is deleted
  if (user.deleted_at !== null) {
    throw new ApiError(403, "Cannot change password for deleted account");
  }

  const hashed = await bcrypt.hash(data.new_password, 10);

  await prisma.$transaction(async (tx) => {
    await tx.users.update({
      where: { id: user_id },
      data: {
        password_hash: hashed,
      },
    });
    await tx.refresh_tokens.deleteMany({ where: { user_id } });
  });
}
  // =====================================================
  // GET CURRENT USER
  // =====================================================
  async getMe(user_id: number): Promise<UserResponse | null> {
    const user = await prisma.users.findUnique({
      where: { id: user_id },
      include: this.userInclude,
    });

    return user ? mapAuthUserResponse(user as unknown as AuthEntity) : null;
  }

  // =====================================================
  // REFRESH TOKEN
  // =====================================================
  async refreshToken(refreshToken: string): Promise<{
    user: UserResponse;
    token: string;
    refreshToken: string;
  }> {
    const payload = verifyRefreshToken(refreshToken);
    if (!payload) {
      throw new ApiError(401, "Invalid or expired refresh token");
    }

    const oldHash = hashRefreshToken(refreshToken);
    const graceMs = Math.max(
      0,
      Number(process.env.REFRESH_TOKEN_REPLAY_GRACE_MS ?? "30000"),
    );

    return prisma.$transaction(async (tx) => {
      const now = new Date();
      const existing = await tx.refresh_tokens.findUnique({
        where: { token: oldHash },
      });

      if (!existing) {
        if (payload.familyId) {
          await tx.refresh_tokens.updateMany({
            where: { family_id: payload.familyId, revoked_at: null },
            data: { revoked_at: now, reused_at: now },
          });
        }
        throw new ApiError(401, "Refresh token has been revoked or reused");
      }

      if (existing.expires_at <= now) {
        await tx.refresh_tokens.updateMany({
          where: { family_id: existing.family_id ?? payload.familyId, revoked_at: null },
          data: { revoked_at: now },
        });
        throw new ApiError(401, "Invalid or expired refresh token");
      }

      const familyId = existing.family_id ?? payload.familyId ?? randomUUID();

      if (existing.revoked_at) {
        const revokedAge = now.getTime() - existing.revoked_at.getTime();
        if (revokedAge <= graceMs && !existing.reused_at) {
          await tx.refresh_tokens.update({
            where: { id: existing.id },
            data: { reused_at: now },
          });
        } else {
          await tx.refresh_tokens.updateMany({
            where: { family_id: familyId },
            data: { revoked_at: now, reused_at: now },
          });
          throw new ApiError(401, "Refresh token reuse detected");
        }
      } else {
        const rotated = await tx.refresh_tokens.updateMany({
          where: {
            id: existing.id,
            token: oldHash,
            revoked_at: null,
            expires_at: { gt: now },
          },
          data: { revoked_at: now },
        });
        if (rotated.count !== 1) {
          const concurrent = await tx.refresh_tokens.findUnique({
            where: { id: existing.id },
          });
          const concurrentAge = concurrent?.revoked_at
            ? now.getTime() - concurrent.revoked_at.getTime()
            : Number.POSITIVE_INFINITY;
          if (!concurrent?.revoked_at || concurrentAge > graceMs) {
            throw new ApiError(401, "Refresh token is already being used");
          }
          await tx.refresh_tokens.update({
            where: { id: existing.id },
            data: { reused_at: now },
          });
        }
      }

      const user = await tx.users.findUnique({
        where: { id: payload.id },
        include: this.userInclude,
      });
      if (!user || user.deleted_at !== null) {
        await tx.refresh_tokens.updateMany({
          where: { family_id: familyId },
          data: { revoked_at: now, reused_at: now },
        });
        throw new ApiError(401, "User is no longer active");
      }

      const userResponse = mapAuthUserResponse(user as unknown as AuthEntity);
      const token = generateToken({
        id: user.id,
        email: user.email,
        roles: userResponse.roles,
      });
      const nextRefreshToken = generateRefreshToken({
        id: user.id,
        email: user.email,
        roles: userResponse.roles,
      }, familyId);
      const decodedRefreshToken = verifyRefreshToken(nextRefreshToken);

      if (!decodedRefreshToken?.exp) {
        throw new ApiError(500, "Unable to create refresh token");
      }

      const replacementHash = hashRefreshToken(nextRefreshToken);
      await tx.refresh_tokens.create({
        data: {
          token: replacementHash,
          user_id: user.id,
          expires_at: new Date(decodedRefreshToken.exp * 1000),
          family_id: familyId,
        },
      });
      await tx.refresh_tokens.update({
        where: { id: existing.id },
        data: { replaced_by_hash: replacementHash },
      });

      return {
        user: userResponse,
        token,
        refreshToken: nextRefreshToken,
      };
    });
  }

  // =====================================================
  // LOGOUT USER
  // =====================================================
  async logout(user_id: number): Promise<void> {
    // Revoke all refresh tokens for this user
    await prisma.refresh_tokens.deleteMany({
      where: { user_id },
    });
  }
}

export const authService = new AuthService();
