import {
  ApiError,
  generateRefreshToken,
  generateToken,
  hashRefreshToken,
  prisma,
  verifyRefreshToken,
} from "../utils";
import bcrypt from "bcryptjs";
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
    const refreshToken = generateRefreshToken({
      id: user.id,
      email: user.email,
      roles,
    });
    const decodedRefreshToken = verifyRefreshToken(refreshToken);

    if (!decodedRefreshToken?.exp) {
      throw new ApiError(500, "Unable to create refresh token");
    }

    await prisma.refresh_tokens.create({
      data: {
        token: hashRefreshToken(refreshToken),
        user_id: user.id,
        expires_at: new Date(decodedRefreshToken.exp * 1000),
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

  await prisma.users.update({
    where: { id: user_id },
    data: {
      password_hash: hashed,
    },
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

    return prisma.$transaction(async (tx) => {
      const revoked = await tx.refresh_tokens.deleteMany({
        where: {
          token: hashRefreshToken(refreshToken),
          user_id: payload.id,
          expires_at: { gt: new Date() },
        },
      });

      if (revoked.count !== 1) {
        throw new ApiError(401, "Refresh token has been revoked or already used");
      }

      const user = await tx.users.findUnique({
        where: { id: payload.id },
        include: this.userInclude,
      });
      if (!user || user.deleted_at !== null) {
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
      });
      const decodedRefreshToken = verifyRefreshToken(nextRefreshToken);

      if (!decodedRefreshToken?.exp) {
        throw new ApiError(500, "Unable to create refresh token");
      }

      await tx.refresh_tokens.create({
        data: {
          token: hashRefreshToken(nextRefreshToken),
          user_id: user.id,
          expires_at: new Date(decodedRefreshToken.exp * 1000),
        },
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
