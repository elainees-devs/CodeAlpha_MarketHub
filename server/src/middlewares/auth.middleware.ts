import { Request, Response, NextFunction } from "express";
import { prisma, verifyToken } from "../utils";
import { IRole } from "../types/interfaces.types";

// Extend the Express Request type to include the user
export interface AuthRequest extends Request {
  user?: {
    id: number;
    name: string;
    email: string;
    roles: IRole[];
  };
}

export const authenticateMiddleware = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.split(" ")[1];

    if (!token) {
      return res.status(401).json({ message: "Authentication token required" });
    }

    const decoded = verifyToken(token);
    if (!decoded) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }

    const user = await prisma.users.findUnique({
      where: { id: decoded.id },
      select: {
        id: true,
        name: true,
        email: true,
        deleted_at: true,
        user_roles: {
          include: {
            roles: true,
          },
        },
      },
    });

    if (!user) {
      return res.status(401).json({ message: "User no longer exists" });
    }

    // Check if account is deleted
    if (user.deleted_at !== null) {
      return res.status(401).json({ message: "Account has been deleted" });
    }

    // NORMALIZE USER
   req.user = {
  id: user.id,
  name: user.name,
  email: user.email,
  roles: user.user_roles.map((ur) => ur.roles),
};

    next();
  } catch (error) {
    return res.status(403).json({ message: "Invalid or expired token" });
  }
};
