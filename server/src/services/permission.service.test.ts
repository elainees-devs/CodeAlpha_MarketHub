import { permissionService } from './permission.service';
import { prisma } from '../utils';
import { ApiError } from '../utils';

jest.mock('../utils', () => {
  const actual = jest.requireActual('../utils');
  return {
    ...actual,
    prisma: {
      users: {
        findUnique: jest.fn(),
      },
      permissions: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
      },
      user_permissions: {
        findUnique: jest.fn(),
        create: jest.fn(),
        deleteMany: jest.fn(),
        findMany: jest.fn(),
      },
    },
    ApiError: class ApiError extends Error {
      constructor(public statusCode: number, message: string) {
        super(message);
      }
    },
  };
});

describe('Permission Service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('grantPermissionToUser', () => {
    it('should grant permission to user successfully', async () => {
      (prisma.users.findUnique as jest.Mock).mockResolvedValue({ id: 1, name: 'User' });
      (prisma.permissions.findUnique as jest.Mock).mockResolvedValue({ id: 1, name: 'CREATE_PRODUCT' });
      (prisma.user_permissions.findUnique as jest.Mock).mockResolvedValue(null);
      (prisma.user_permissions.create as jest.Mock).mockResolvedValue({
        user_id: 1,
        permission_id: 1,
        permissions: { name: 'CREATE_PRODUCT' },
      });

      const result = await permissionService.grantPermissionToUser(1, 'CREATE_PRODUCT');

      expect(result).toBeDefined();
      expect(result.user_id).toBe(1);
      expect(prisma.user_permissions.create).toHaveBeenCalled();
    });

    it('should throw error if user not found', async () => {
      (prisma.users.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(permissionService.grantPermissionToUser(999, 'CREATE_PRODUCT')).rejects.toThrow(
        'User not found'
      );
    });

    it('should return existing grant when permission is already granted', async () => {
      (prisma.users.findUnique as jest.Mock).mockResolvedValue({ id: 1, name: 'User' });
      (prisma.permissions.findUnique as jest.Mock).mockResolvedValue({ id: 1, name: 'CREATE_PRODUCT' });
      (prisma.user_permissions.findUnique as jest.Mock).mockResolvedValue({ user_id: 1, permission_id: 1 });

      await expect(permissionService.grantPermissionToUser(1, 'CREATE_PRODUCT')).resolves.toEqual({
        user_id: 1,
        permission_id: 1,
      });
      expect(prisma.user_permissions.create).not.toHaveBeenCalled();
    });
  });

  describe('revokePermissionFromUser', () => {
    it('should revoke permission from user successfully', async () => {
      (prisma.users.findUnique as jest.Mock).mockResolvedValue({ id: 1, name: 'User' });
      (prisma.permissions.findUnique as jest.Mock).mockResolvedValue({ id: 1, name: 'CREATE_PRODUCT' });
      (prisma.user_permissions.deleteMany as jest.Mock).mockResolvedValue({ count: 1 });

      const result = await permissionService.revokePermissionFromUser(1, 'CREATE_PRODUCT');

      expect(result).toBe(1);
      expect(prisma.user_permissions.deleteMany).toHaveBeenCalled();
    });

    it('should throw error if permission not granted', async () => {
      (prisma.users.findUnique as jest.Mock).mockResolvedValue({ id: 1, name: 'User' });
      (prisma.permissions.findUnique as jest.Mock).mockResolvedValue({ id: 1, name: 'CREATE_PRODUCT' });
      (prisma.user_permissions.deleteMany as jest.Mock).mockResolvedValue({ count: 0 });

      await expect(permissionService.revokePermissionFromUser(1, 'CREATE_PRODUCT')).rejects.toThrow(
        'Permission not granted'
      );
    });
  });

  describe('getUserDirectPermissions', () => {
    it('should return user direct permissions', async () => {
      (prisma.users.findUnique as jest.Mock).mockResolvedValue({ id: 1, name: 'User' });
      (prisma.user_permissions.findMany as jest.Mock).mockResolvedValue([
        { permissions: { name: 'CREATE_PRODUCT' } },
        { permissions: { name: 'DELETE_PRODUCT' } },
      ]);

      const permissions = await permissionService.getUserDirectPermissions(1);

      expect(permissions).toEqual(['CREATE_PRODUCT', 'DELETE_PRODUCT']);
    });

    it('should return empty array if user has no direct permissions', async () => {
      (prisma.users.findUnique as jest.Mock).mockResolvedValue({ id: 1, name: 'User' });
      (prisma.user_permissions.findMany as jest.Mock).mockResolvedValue([]);

      const permissions = await permissionService.getUserDirectPermissions(1);

      expect(permissions).toEqual([]);
    });
  });

  describe('isValidPermission', () => {
    it('should validate known permission', () => {
      const isValid = permissionService.isValidPermission('CREATE_PRODUCT');
      expect(isValid).toBe(true);
    });

    it('should reject unknown permission', () => {
      const isValid = permissionService.isValidPermission('INVALID_PERMISSION');
      expect(isValid).toBe(false);
    });
  });

  describe('listAllPermissions', () => {
    it('should return all available permissions', async () => {
      const permissions = await permissionService.listAllPermissions();
      expect(Array.isArray(permissions)).toBe(true);
      expect(permissions.length).toBeGreaterThan(0);
      expect(permissions).toContain('CREATE_PRODUCT');
    });
  });
});
