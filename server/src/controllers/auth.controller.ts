import { Request, Response, NextFunction } from "express";
import { authService } from "../services/auth.service";
import {
  RegisterInput,
  LoginInput,
  ChangePasswordInput,
  RefreshTokenInput,
  VerifyTokenInput,
} from "../schemas";
import { verifyToken } from "../utils";

class AuthController {
  // =====================================================
  // REGISTER USER
  // =====================================================
  async register(req: Request, res: Response, next: NextFunction) {
    try {
      const data: RegisterInput = req.body;

      const user = await authService.register(data);

      return res.status(201).json({
        success: true,
        message: "User registered successfully",
        data: {
          user,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  // =====================================================
  // LOGIN USER
  // =====================================================
  async login(req: Request, res: Response, next: NextFunction) {
    try {
      const data: LoginInput = req.body;

      const result = await authService.login(data);

      return res.status(200).json({
        success: true,
        message: "Login successful",
        data: {
          user: result.user,
          token: result.token,
          refreshToken: result.refreshToken,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  // =====================================================
  // GET CURRENT USER
  // =====================================================
  async getMe(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).user?.id;

      if (!userId) {
        return res.status(401).json({
          success: false,
          message: "Unauthorized",
        });
      }

      const user = await authService.getMe(userId);

      return res.status(200).json({
        success: true,
        message: "User retrieved successfully",
        data: {
          user,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  // =====================================================
  // CHANGE PASSWORD
  // =====================================================
  async changePassword(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).user!.id;
      const data: ChangePasswordInput = req.body;

      await authService.changePassword(userId, data);

      return res.status(200).json({
        success: true,
        message: "Password updated successfully",
      });
    } catch (error) {
      next(error);
    }
  }

  // =====================================================
  // REFRESH TOKEN
  // =====================================================
  async refreshToken(req: Request, res: Response, next: NextFunction) {
    try {
      const data: RefreshTokenInput = req.body;
      const result = await authService.refreshToken(data.refreshToken);

      return res.status(200).json({
        success: true,
        message: "Token refreshed successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  // =====================================================
  // VERIFY TOKEN
  // =====================================================
  async verifyToken(req: Request, res: Response, next: NextFunction) {
    try {
      const data: VerifyTokenInput = req.body;
      const { token } = data;

      const decoded = verifyToken(token);

      if (!decoded) {
        return res.status(401).json({
          success: false,
          message: "Invalid or expired token",
        });
      }

      return res.status(200).json({
        success: true,
        message: "Token is valid",
        data: {
          valid: true,
          payload: {
            id: decoded.id,
            email: decoded.email,
            roles: decoded.roles,
            jti: decoded.jti,
          },
        },
      });
    } catch (error) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired token",
      });
    }
  }

  // =====================================================
  // LOGOUT
  // =====================================================
  async logout(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).user!.id;

      await authService.logout(userId);

      return res.status(200).json({
        success: true,
        message: "Logged out successfully",
      });
    } catch (error) {
      next(error);
    }
  }
}

export const authController = new AuthController();