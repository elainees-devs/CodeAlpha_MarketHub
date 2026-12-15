import { Request, Response, NextFunction } from 'express';
import { authenticateMiddleware } from '../middlewares/auth.middleware';
import { prisma } from '../utils';
import jwt from 'jsonwebtoken';

// Mock Prisma
jest.mock('../utils', () => ({
  prisma: {
    users: {
      findUnique: jest.fn(),
    },
  },
}));

// Mock jsonwebtoken
jest.mock('jsonwebtoken');
const jwtMock = jwt as jest.Mocked<typeof jwt>;

describe('Auth Middleware - Step 1 Security Tests', () => {
  let mockRequest: Partial<Request>;
  let mockResponse: Partial<Response>;
  let mockNext: NextFunction;

  beforeEach(() => {
    jest.clearAllMocks();

    mockRequest = {
      headers: {},
    };

    mockResponse = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };

    mockNext = jest.fn();

    process.env.JWT_SECRET = 'test-secret';
  });

  describe('Deleted Account Protection', () => {
    it('should reject authentication when deleted_at is not null', async () => {
      const mockToken = 'valid-token';
      const mockUser = {
        id: 1,
        name: 'Deleted User',
        email: 'deleted@example.com',
        deleted_at: new Date('2026-01-01'), // Account is deleted
        user_roles: [],
      };

      mockRequest.headers = {
        authorization: `Bearer ${mockToken}`,
      };

      jwtMock.verify = jest.fn().mockReturnValue({ id: 1 });
      (prisma.users.findUnique as jest.Mock).mockResolvedValue(mockUser);

      await authenticateMiddleware(
        mockRequest as any,
        mockResponse as any,
        mockNext
      );

      expect(mockResponse.status).toHaveBeenCalledWith(401);
      expect(mockResponse.json).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'Account has been deleted',
        })
      );
      expect(mockNext).not.toHaveBeenCalled();
    });

    it('should allow authentication when deleted_at is null', async () => {
      const mockToken = 'valid-token';
      const mockUser = {
        id: 1,
        name: 'Active User',
        email: 'active@example.com',
        deleted_at: null, // Account is active
        user_roles: [
          {
            roles: {
              id: 1,
              name: 'CUSTOMER',
            },
          },
        ],
      };

      mockRequest.headers = {
        authorization: `Bearer ${mockToken}`,
      };

      jwtMock.verify = jest.fn().mockReturnValue({ id: 1 });
      (prisma.users.findUnique as jest.Mock).mockResolvedValue(mockUser);

      await authenticateMiddleware(
        mockRequest as any,
        mockResponse as any,
        mockNext
      );

      expect(mockNext).toHaveBeenCalled();
      expect(mockResponse.status).not.toHaveBeenCalled();
    });

    it('should include deleted_at in user query', async () => {
      const mockToken = 'valid-token';
      const mockUser = {
        id: 1,
        name: 'User',
        email: 'user@example.com',
        deleted_at: null,
        user_roles: [],
      };

      mockRequest.headers = {
        authorization: `Bearer ${mockToken}`,
      };

      jwtMock.verify = jest.fn().mockReturnValue({ id: 1 });
      (prisma.users.findUnique as jest.Mock).mockResolvedValue(mockUser);

      await authenticateMiddleware(
        mockRequest as any,
        mockResponse as any,
        mockNext
      );

      expect(prisma.users.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          select: expect.objectContaining({
            deleted_at: true,
          }),
        })
      );
    });
  });

  describe('Authentication Token Validation', () => {
    it('should reject request without authorization header', async () => {
      mockRequest.headers = {};

      await authenticateMiddleware(
        mockRequest as any,
        mockResponse as any,
        mockNext
      );

      expect(mockResponse.status).toHaveBeenCalledWith(401);
      expect(mockResponse.json).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'Authentication token required',
        })
      );
      expect(mockNext).not.toHaveBeenCalled();
    });

    it('should reject request with malformed authorization header', async () => {
      mockRequest.headers = {
        authorization: 'InvalidFormat',
      };

      await authenticateMiddleware(
        mockRequest as any,
        mockResponse as any,
        mockNext
      );

      expect(mockResponse.status).toHaveBeenCalledWith(401);
      expect(mockNext).not.toHaveBeenCalled();
    });

    it('should extract token from Bearer scheme', async () => {
      const mockUser = {
        id: 1,
        name: 'User',
        email: 'user@example.com',
        deleted_at: null,
        user_roles: [],
      };

      mockRequest.headers = {
        authorization: 'Bearer valid-token',
      };

      jwtMock.verify = jest.fn().mockReturnValue({ id: 1 });
      (prisma.users.findUnique as jest.Mock).mockResolvedValue(mockUser);

      await authenticateMiddleware(
        mockRequest as any,
        mockResponse as any,
        mockNext
      );

      expect(jwtMock.verify).toHaveBeenCalledWith('valid-token', 'test-secret');
    });

    it('should reject invalid or expired token', async () => {
      mockRequest.headers = {
        authorization: 'Bearer invalid-token',
      };

      jwtMock.verify = jest.fn().mockImplementation(() => {
        throw new Error('Token verification failed');
      });

      await authenticateMiddleware(
        mockRequest as any,
        mockResponse as any,
        mockNext
      );

      expect(mockResponse.status).toHaveBeenCalledWith(403);
      expect(mockResponse.json).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'Invalid or expired token',
        })
      );
      expect(mockNext).not.toHaveBeenCalled();
    });

    it('should reject when user no longer exists', async () => {
      mockRequest.headers = {
        authorization: 'Bearer valid-token',
      };

      jwtMock.verify = jest.fn().mockReturnValue({ id: 1 });
      (prisma.users.findUnique as jest.Mock).mockResolvedValue(null);

      await authenticateMiddleware(
        mockRequest as any,
        mockResponse as any,
        mockNext
      );

      expect(mockResponse.status).toHaveBeenCalledWith(401);
      expect(mockResponse.json).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'User no longer exists',
        })
      );
      expect(mockNext).not.toHaveBeenCalled();
    });
  });

  describe('User Data Normalization', () => {
    it('should normalize user data and attach to request', async () => {
      const mockUser = {
        id: 1,
        name: 'John Doe',
        email: 'john@example.com',
        deleted_at: null,
        user_roles: [
          {
            roles: {
              id: 1,
              name: 'CUSTOMER',
            },
          },
          {
            roles: {
              id: 2,
              name: 'USER',
            },
          },
        ],
      };

      mockRequest.headers = {
        authorization: 'Bearer valid-token',
      };

      jwtMock.verify = jest.fn().mockReturnValue({ id: 1 });
      (prisma.users.findUnique as jest.Mock).mockResolvedValue(mockUser);

      await authenticateMiddleware(
        mockRequest as any,
        mockResponse as any,
        mockNext
      );

      expect((mockRequest as any).user).toBeDefined();
      expect((mockRequest as any).user.id).toBe(1);
      expect((mockRequest as any).user.name).toBe('John Doe');
      expect((mockRequest as any).user.email).toBe('john@example.com');
      expect((mockRequest as any).user.roles).toHaveLength(2);
      expect((mockRequest as any).user.roles[0].name).toBe('CUSTOMER');
    });

    it('should handle user with no roles', async () => {
      const mockUser = {
        id: 1,
        name: 'User',
        email: 'user@example.com',
        deleted_at: null,
        user_roles: [],
      };

      mockRequest.headers = {
        authorization: 'Bearer valid-token',
      };

      jwtMock.verify = jest.fn().mockReturnValue({ id: 1 });
      (prisma.users.findUnique as jest.Mock).mockResolvedValue(mockUser);

      await authenticateMiddleware(
        mockRequest as any,
        mockResponse as any,
        mockNext
      );

      expect((mockRequest as any).user.roles).toStrictEqual([]);
      expect(mockNext).toHaveBeenCalled();
    });
  });

  describe('Middleware Chain', () => {
    it('should call next() on successful authentication', async () => {
      const mockUser = {
        id: 1,
        name: 'User',
        email: 'user@example.com',
        deleted_at: null,
        user_roles: [],
      };

      mockRequest.headers = {
        authorization: 'Bearer valid-token',
      };

      jwtMock.verify = jest.fn().mockReturnValue({ id: 1 });
      (prisma.users.findUnique as jest.Mock).mockResolvedValue(mockUser);

      await authenticateMiddleware(
        mockRequest as any,
        mockResponse as any,
        mockNext
      );

      expect(mockNext).toHaveBeenCalledTimes(1);
    });

    it('should not call next() on authentication failure', async () => {
      mockRequest.headers = {};

      await authenticateMiddleware(
        mockRequest as any,
        mockResponse as any,
        mockNext
      );

      expect(mockNext).not.toHaveBeenCalled();
    });
  });
});
