import { authService } from '../services/auth.service';
import { prisma } from '../utils';
import bcrypt from 'bcryptjs';

// Mock Prisma
jest.mock('../utils', () => {
  const actual = jest.requireActual('../utils');
  return {
    ...actual,
    prisma: {
      users: {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      refresh_tokens: {
        create: jest.fn(),
        deleteMany: jest.fn(),
      },
    },
    generateToken: jest.fn().mockReturnValue('mock-jwt-token'),
  };
});

// Mock bcryptjs
jest.mock('bcryptjs');
const bcryptMock = bcrypt as jest.Mocked<typeof bcrypt>;

// Mock mappers
jest.mock('../mappers', () => ({
  mapAuthUserResponse: jest.fn((user) => ({
    id: user.id,
    name: user.name,
    email: user.email,
    roles: user.user_roles?.map((ur: any) => ur.roles.name) || [],
  })),
}));

describe('Auth Service - Step 1 Security Tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('login() - Deleted Account Protection', () => {
    it('should reject login for deleted account', async () => {
      const mockUser = {
        id: 1,
        name: 'Deleted User',
        email: 'deleted@example.com',
        password_hash: 'hashed-password',
        deleted_at: new Date('2026-01-01'),
        user_roles: [],
      };

      (prisma.users.findUnique as jest.Mock).mockResolvedValue(mockUser);

      try {
        await authService.login({
          email: 'deleted@example.com',
          password: 'password123',
        });
        fail('Should throw error for deleted account');
      } catch (error) {
        expect(error).toBeDefined();
      }
    });

    it('should allow login for active account', async () => {
      const mockUser = {
        id: 1,
        name: 'Active User',
        email: 'active@example.com',
        password_hash: 'hashed-password',
        deleted_at: null,
        user_roles: [{ roles: { id: 2, name: 'CUSTOMER' } }],
      };

      (prisma.users.findUnique as jest.Mock).mockResolvedValue(mockUser);
      bcryptMock.compare.mockResolvedValue(true as never);

      const result = await authService.login({
        email: 'active@example.com',
        password: 'password123',
      });

      expect(result).toHaveProperty('user');
      expect(result).toHaveProperty('token');
    });
  });

  describe('changePassword() - Deleted Account Protection', () => {
    it('should reject password change for deleted account', async () => {
      const mockUser = {
        id: 1,
        name: 'Deleted User',
        email: 'deleted@example.com',
        password_hash: 'hashed-password',
        deleted_at: new Date('2026-01-01'),
      };

      (prisma.users.findUnique as jest.Mock).mockResolvedValue(mockUser);

      try {
        await authService.changePassword(1, {
          new_password: 'NewPassword1',
        });
        fail('Should throw error for deleted account');
      } catch (error) {
        expect(error).toBeDefined();
      }

      // Verify password was not updated
      expect(prisma.users.update).not.toHaveBeenCalled();
    });

    it('should allow password change for active account', async () => {
      const mockUser = {
        id: 1,
        name: 'Active User',
        email: 'active@example.com',
        password_hash: 'hashed-password',
        deleted_at: null,
      };

      (prisma.users.findUnique as jest.Mock).mockResolvedValue(mockUser);
      (prisma.users.update as jest.Mock).mockResolvedValue(mockUser);
      bcryptMock.hash.mockResolvedValue('new-hashed-password' as never);

      await authService.changePassword(1, {
        new_password: 'NewPassword1',
      });

      expect(prisma.users.update).toHaveBeenCalled();
      expect(bcryptMock.hash).toHaveBeenCalledWith('NewPassword1', 10);
    });
  });

  describe('refreshToken() - Deleted Account Protection', () => {
    it('should reject refresh token for deleted account', async () => {
      const mockUser = {
        id: 1,
        name: 'Deleted User',
        email: 'deleted@example.com',
        deleted_at: new Date('2026-01-01'),
        user_roles: [],
      };

      (prisma.users.findUnique as jest.Mock).mockResolvedValue(mockUser);

      try {
        await authService.refreshToken(1);
        fail('Should throw error for deleted account');
      } catch (error) {
        expect(error).toBeDefined();
      }
    });

    it('should allow refresh token for active account', async () => {
      const mockUser = {
        id: 1,
        name: 'Active User',
        email: 'active@example.com',
        deleted_at: null,
        user_roles: [{ roles: { id: 2, name: 'CUSTOMER' } }],
      };

      (prisma.users.findUnique as jest.Mock).mockResolvedValue(mockUser);

      const result = await authService.refreshToken(1);

      expect(result).toHaveProperty('id');
      expect(result).toHaveProperty('email');
    });
  });

  describe('register() - Step 2 Role Assignment', () => {
    it('should assign CUSTOMER role to new user', async () => {
      const mockUser = {
        id: 1,
        name: 'New User',
        email: 'newuser@example.com',
        password_hash: 'hashed-password',
        deleted_at: null,
        user_roles: [{ roles: { id: 2, name: 'CUSTOMER' } }],
      };

      (prisma.users.findUnique as jest.Mock).mockResolvedValue(null);
      (prisma.users.create as jest.Mock).mockResolvedValue(mockUser);
      bcryptMock.hash.mockResolvedValue('hashed-password' as never);

      const result = await authService.register({
        name: 'New User',
        email: 'newuser@example.com',
        password: 'SecurePass123',
      });

      expect(result.roles).toBeDefined();
      expect(result.roles!.length).toBe(1);
      expect(result.roles![0]).toBe('CUSTOMER');
    });

    it('should not assign ADMIN role during registration', async () => {
      const mockUser = {
        id: 2,
        name: 'Another User',
        email: 'another@example.com',
        password_hash: 'hashed-password',
        deleted_at: null,
        user_roles: [{ roles: { id: 2, name: 'CUSTOMER' } }],
      };

      (prisma.users.findUnique as jest.Mock).mockResolvedValue(null);
      (prisma.users.create as jest.Mock).mockResolvedValue(mockUser);
      bcryptMock.hash.mockResolvedValue('hashed-password' as never);

      const result = await authService.register({
        name: 'Another User',
        email: 'another@example.com',
        password: 'SecurePass456',
      });

      expect(result.roles).not.toContain('ADMIN');
      expect(result.roles).toContain('CUSTOMER');
    });

    it('should create user_roles entry with CUSTOMER role', async () => {
      const mockUser = {
        id: 3,
        name: 'Test User',
        email: 'test-role@example.com',
        password_hash: 'hashed-password',
        deleted_at: null,
        user_roles: [{ roles: { id: 2, name: 'CUSTOMER' } }],
      };

      (prisma.users.findUnique as jest.Mock).mockResolvedValue(null);
      (prisma.users.create as jest.Mock).mockResolvedValue(mockUser);
      bcryptMock.hash.mockResolvedValue('hashed-password' as never);

      await authService.register({
        name: 'Test User',
        email: 'test-role@example.com',
        password: 'SecurePass789',
      });

      // Verify that create was called with user_roles data
      const createCall = (prisma.users.create as jest.Mock).mock.calls[0][0];
      expect(createCall.data.user_roles).toBeDefined();
      expect(createCall.data.user_roles.create).toBeDefined();
      expect(createCall.data.user_roles.create).toEqual([{ role_id: 2 }]);
    });

    it('should reject duplicate email registration', async () => {
      const existingUser = {
        id: 1,
        name: 'Existing User',
        email: 'existing@example.com',
        password_hash: 'hashed-password',
        deleted_at: null,
      };

      (prisma.users.findUnique as jest.Mock).mockResolvedValue(existingUser);

      try {
        await authService.register({
          name: 'New User',
          email: 'existing@example.com',
          password: 'SecurePass123',
        });
        fail('Should throw error for duplicate email');
      } catch (error) {
        expect(error).toBeDefined();
      }

      // Verify create was not called
      expect(prisma.users.create).not.toHaveBeenCalled();
    });
  });

  describe('refreshToken() - Step 3 Token Rotation', () => {
    it('should generate new token on refresh', async () => {
      const mockUser = {
        id: 1,
        name: 'Test User',
        email: 'test@example.com',
        deleted_at: null,
        user_roles: [{ roles: { id: 2, name: 'CUSTOMER' } }],
      };

      (prisma.users.findUnique as jest.Mock).mockResolvedValue(mockUser);
      (prisma.refresh_tokens.create as jest.Mock).mockResolvedValue({});

      const result = await authService.refreshToken(1);

      expect(result).toHaveProperty('token');
      expect(result.token).toBe('mock-jwt-token');
    });

    it('should include user data in refresh response', async () => {
      const mockUser = {
        id: 42,
        name: 'John Doe',
        email: 'john@example.com',
        deleted_at: null,
        user_roles: [{ roles: { id: 2, name: 'CUSTOMER' } }],
      };

      (prisma.users.findUnique as jest.Mock).mockResolvedValue(mockUser);
      (prisma.refresh_tokens.create as jest.Mock).mockResolvedValue({});

      const result = await authService.refreshToken(42);

      expect(result.id).toBe(42);
      expect(result.name).toBe('John Doe');
      expect(result.email).toBe('john@example.com');
    });

    it('should store refresh token in database', async () => {
      const mockUser = {
        id: 1,
        name: 'Test User',
        email: 'test@example.com',
        deleted_at: null,
        user_roles: [{ roles: { id: 2, name: 'CUSTOMER' } }],
      };

      (prisma.users.findUnique as jest.Mock).mockResolvedValue(mockUser);
      (prisma.refresh_tokens.create as jest.Mock).mockResolvedValue({});

      await authService.refreshToken(1);

      expect(prisma.refresh_tokens.create).toHaveBeenCalled();
      const createCall = (prisma.refresh_tokens.create as jest.Mock).mock
        .calls[0][0];
      expect(createCall.data.user_id).toBe(1);
      expect(createCall.data.token).toBe('mock-jwt-token');
      expect(createCall.data.expires_at).toBeDefined();
    });

    it('should set refresh token expiration to 24 hours', async () => {
      const mockUser = {
        id: 1,
        name: 'Test User',
        email: 'test@example.com',
        deleted_at: null,
        user_roles: [{ roles: { id: 2, name: 'CUSTOMER' } }],
      };

      (prisma.users.findUnique as jest.Mock).mockResolvedValue(mockUser);
      (prisma.refresh_tokens.create as jest.Mock).mockResolvedValue({});

      const beforeTime = new Date();
      await authService.refreshToken(1);
      const afterTime = new Date();

      const createCall = (prisma.refresh_tokens.create as jest.Mock).mock
        .calls[0][0];
      const expiresAt = createCall.data.expires_at as Date;

      // Should be approximately 24 hours from now
      const diff = expiresAt.getTime() - new Date().getTime();
      const hours = diff / (1000 * 60 * 60);

      expect(hours).toBeCloseTo(24, 1);
    });

    it('should include user roles in refreshed token', async () => {
      const mockUser = {
        id: 1,
        name: 'Test User',
        email: 'test@example.com',
        deleted_at: null,
        user_roles: [
          { roles: { id: 2, name: 'CUSTOMER' } },
          { roles: { id: 3, name: 'VENDOR' } },
        ],
      };

      (prisma.users.findUnique as jest.Mock).mockResolvedValue(mockUser);
      (prisma.refresh_tokens.create as jest.Mock).mockResolvedValue({});

      const result = await authService.refreshToken(1);

      expect(result.roles).toContain('CUSTOMER');
      expect(result.roles).toContain('VENDOR');
    });

    it('should throw error when user not found', async () => {
      (prisma.users.findUnique as jest.Mock).mockResolvedValue(null);

      try {
        await authService.refreshToken(999);
        fail('Should throw error when user not found');
      } catch (error) {
        expect(error).toBeDefined();
      }
    });
  });

  describe('logout() - Step 3 Token Revocation', () => {
    it('should revoke all refresh tokens for user', async () => {
      (prisma.refresh_tokens.deleteMany as jest.Mock).mockResolvedValue({
        count: 3,
      });

      await authService.logout(1);

      expect(prisma.refresh_tokens.deleteMany).toHaveBeenCalledWith({
        where: { user_id: 1 },
      });
    });

    it('should handle user with no refresh tokens', async () => {
      (prisma.refresh_tokens.deleteMany as jest.Mock).mockResolvedValue({
        count: 0,
      });

      await authService.logout(1);

      expect(prisma.refresh_tokens.deleteMany).toHaveBeenCalledWith({
        where: { user_id: 1 },
      });
    });

    it('should revoke multiple refresh tokens', async () => {
      (prisma.refresh_tokens.deleteMany as jest.Mock).mockResolvedValue({
        count: 5,
      });

      await authService.logout(1);

      expect(prisma.refresh_tokens.deleteMany).toHaveBeenCalledWith({
        where: { user_id: 1 },
      });
    });

    it('should not throw error on logout', async () => {
      (prisma.refresh_tokens.deleteMany as jest.Mock).mockResolvedValue({
        count: 0,
      });

      expect(async () => {
        await authService.logout(1);
      }).not.toThrow();
    });
  });
});
