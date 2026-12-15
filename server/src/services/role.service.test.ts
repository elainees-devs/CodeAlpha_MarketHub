import { roleService } from './role.service';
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
      roles: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
      },
      permissions: {
        findUnique: jest.fn(),
      },
      user_roles: {
        findUnique: jest.fn(),
        create: jest.fn(),
        deleteMany: jest.fn(),
        findMany: jest.fn(),
      },
      role_permissions: {
        findUnique: jest.fn(),
        create: jest.fn(),
        deleteMany: jest.fn(),
      },
    },
    ApiError: class ApiError extends Error {
      constructor(public statusCode: number, message: string) {
        super(message);
      }
    },
  };
});

describe('Role Service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('getAllRoles', () => {
    it('should return all roles with permissions', async () => {
      (prisma.roles.findMany as jest.Mock).mockResolvedValue([
        {
          id: 1,
          name: 'ADMIN',
          role_permissions: [
            { permissions: { id: 1, name: 'CREATE_PRODUCT' } },
          ],
        },
        {
          id: 2,
          name: 'CUSTOMER',
          role_permissions: [
            { permissions: { id: 2, name: 'READ_PRODUCT' } },
          ],
        },
      ]);

      const roles = await roleService.getAllRoles();

      expect(Array.isArray(roles.data)).toBe(true);
      expect(roles.data.length).toBe(2);
      expect(roles.data[0].name).toBe('ADMIN');
    });
  });

  describe('getRoleById', () => {
    it('should get role by ID with permissions', async () => {
      (prisma.roles.findUnique as jest.Mock).mockResolvedValue({
        id: 1,
        name: 'ADMIN',
        role_permissions: [
          { permissions: { id: 1, name: 'CREATE_PRODUCT' } },
        ],
      });

      const role = await roleService.getRoleById(1);

      expect(role).toBeDefined();
      expect(role.name).toBe('ADMIN');
    });

    it('should throw error if role not found', async () => {
      (prisma.roles.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(roleService.getRoleById(999)).rejects.toThrow('Role not found');
    });
  });

  describe('getRoleByName', () => {
    it('should get role by name with permissions', async () => {
      (prisma.roles.findUnique as jest.Mock).mockResolvedValue({
        id: 1,
        name: 'ADMIN',
        role_permissions: [
          { permissions: { id: 1, name: 'CREATE_PRODUCT' } },
        ],
      });

      const role = await roleService.getRoleByName('ADMIN');

      expect(role).toBeDefined();
      expect(role.name).toBe('ADMIN');
    });

    it('should throw error if role not found', async () => {
      (prisma.roles.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(roleService.getRoleByName('INVALID')).rejects.toThrow('Role not found');
    });
  });

  describe('assignRoleToUser', () => {
    it('should assign role to user successfully', async () => {
      (prisma.users.findUnique as jest.Mock).mockResolvedValue({ id: 1, name: 'User' });
      (prisma.roles.findUnique as jest.Mock).mockResolvedValue({ id: 2, name: 'VENDOR' });
      (prisma.user_roles.findUnique as jest.Mock).mockResolvedValue(null);
      (prisma.user_roles.create as jest.Mock).mockResolvedValue({
        user_id: 1,
        role_id: 2,
        roles: {
          role_permissions: [
            { permissions: { name: 'CREATE_PRODUCT' } },
          ],
        },
      });

      const result = await roleService.assignRoleToUser(1, 2);

      expect(result).toBeDefined();
      expect(result.user_id).toBe(1);
      expect(result.role_id).toBe(2);
    });

    it('should throw error if user not found', async () => {
      (prisma.users.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(roleService.assignRoleToUser(999, 2)).rejects.toThrow('User not found');
    });

    it('should throw error if role not found', async () => {
      (prisma.users.findUnique as jest.Mock).mockResolvedValue({ id: 1, name: 'User' });
      (prisma.roles.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(roleService.assignRoleToUser(1, 999)).rejects.toThrow('Role not found');
    });

    it('should throw error if role already assigned', async () => {
      (prisma.users.findUnique as jest.Mock).mockResolvedValue({ id: 1, name: 'User' });
      (prisma.roles.findUnique as jest.Mock).mockResolvedValue({ id: 2, name: 'VENDOR' });
      (prisma.user_roles.findUnique as jest.Mock).mockResolvedValue({ user_id: 1, role_id: 2 });

      await expect(roleService.assignRoleToUser(1, 2)).rejects.toThrow('Role already assigned');
    });
  });

  describe('removeRoleFromUser', () => {
    it('should remove role from user successfully', async () => {
      (prisma.users.findUnique as jest.Mock).mockResolvedValue({ id: 1, name: 'User' });
      (prisma.roles.findUnique as jest.Mock).mockResolvedValue({ id: 2, name: 'VENDOR' });
      (prisma.user_roles.deleteMany as jest.Mock).mockResolvedValue({ count: 1 });

      const result = await roleService.removeRoleFromUser(1, 2);

      expect(result).toBe(1);
    });

    it('should throw error if role not assigned to user', async () => {
      (prisma.users.findUnique as jest.Mock).mockResolvedValue({ id: 1, name: 'User' });
      (prisma.roles.findUnique as jest.Mock).mockResolvedValue({ id: 2, name: 'VENDOR' });
      (prisma.user_roles.deleteMany as jest.Mock).mockResolvedValue({ count: 0 });

      await expect(roleService.removeRoleFromUser(1, 2)).rejects.toThrow('Role not assigned');
    });
  });

  describe('getRolePermissions', () => {
    it('should get permissions for a role', async () => {
      (prisma.roles.findUnique as jest.Mock).mockResolvedValue({
        id: 1,
        name: 'VENDOR',
        role_permissions: [
          { permissions: { name: 'CREATE_PRODUCT' } },
          { permissions: { name: 'UPDATE_PRODUCT' } },
        ],
      });

      const permissions = await roleService.getRolePermissions(1);

      expect(Array.isArray(permissions)).toBe(true);
      expect(permissions).toContain('CREATE_PRODUCT');
      expect(permissions).toContain('UPDATE_PRODUCT');
    });
  });

  describe('getUserRoles', () => {
    it('should get all roles for a user', async () => {
      (prisma.users.findUnique as jest.Mock).mockResolvedValue({ id: 1, name: 'User' });
      (prisma.user_roles.findMany as jest.Mock).mockResolvedValue([
        { roles: { name: 'VENDOR' } },
        { roles: { name: 'STAFF' } },
      ]);

      const roles = await roleService.getUserRoles(1);

      expect(Array.isArray(roles)).toBe(true);
      expect(roles).toContain('VENDOR');
      expect(roles).toContain('STAFF');
    });

    it('should return empty array if user has no roles', async () => {
      (prisma.users.findUnique as jest.Mock).mockResolvedValue({ id: 1, name: 'User' });
      (prisma.user_roles.findMany as jest.Mock).mockResolvedValue([]);

      const roles = await roleService.getUserRoles(1);

      expect(roles).toEqual([]);
    });
  });

  describe('grantPermissionToRole', () => {
    it('should grant permission to role successfully', async () => {
      (prisma.roles.findUnique as jest.Mock).mockResolvedValue({ id: 1, name: 'VENDOR' });
      (prisma.permissions.findUnique as jest.Mock).mockResolvedValue({ id: 1, name: 'CREATE_PRODUCT' });
      (prisma.role_permissions.findUnique as jest.Mock).mockResolvedValue(null);
      (prisma.role_permissions.create as jest.Mock).mockResolvedValue({
        role_id: 1,
        permission_id: 1,
        permissions: { name: 'CREATE_PRODUCT' },
      });

      const result = await roleService.grantPermissionToRole(1, 1);

      expect(result).toBeDefined();
      expect(result.role_id).toBe(1);
      expect(result.permission_id).toBe(1);
    });

    it('should throw error if role not found', async () => {
      (prisma.roles.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(roleService.grantPermissionToRole(999, 1)).rejects.toThrow('Role not found');
    });
  });

  describe('revokePermissionFromRole', () => {
    it('should revoke permission from role successfully', async () => {
      (prisma.roles.findUnique as jest.Mock).mockResolvedValue({ id: 1, name: 'VENDOR' });
      (prisma.permissions.findUnique as jest.Mock).mockResolvedValue({ id: 1, name: 'CREATE_PRODUCT' });
      (prisma.role_permissions.deleteMany as jest.Mock).mockResolvedValue({ count: 1 });

      const result = await roleService.revokePermissionFromRole(1, 1);

      expect(result).toBe(1);
    });

    it('should throw error if permission not granted to role', async () => {
      (prisma.roles.findUnique as jest.Mock).mockResolvedValue({ id: 1, name: 'VENDOR' });
      (prisma.permissions.findUnique as jest.Mock).mockResolvedValue({ id: 1, name: 'CREATE_PRODUCT' });
      (prisma.role_permissions.deleteMany as jest.Mock).mockResolvedValue({ count: 0 });

      await expect(roleService.revokePermissionFromRole(1, 1)).rejects.toThrow('Permission not granted');
    });
  });

  describe('getDefaultRolePermissions', () => {
    it('should return default permissions for a role', () => {
      const permissions = roleService.getDefaultRolePermissions('ADMIN');
      expect(Array.isArray(permissions)).toBe(true);
      expect(permissions.length).toBeGreaterThan(0);
    });

    it('should return empty array for invalid role', () => {
      const permissions = roleService.getDefaultRolePermissions('INVALID' as any);
      expect(permissions).toEqual([]);
    });
  });

  describe('userHasRole', () => {
    it('should return true if user has role', async () => {
      (prisma.user_roles.findUnique as jest.Mock).mockResolvedValue({ user_id: 1, role_id: 2 });

      const hasRole = await roleService.userHasRole(1, 2);

      expect(hasRole).toBe(true);
    });

    it('should return false if user does not have role', async () => {
      (prisma.user_roles.findUnique as jest.Mock).mockResolvedValue(null);

      const hasRole = await roleService.userHasRole(1, 2);

      expect(hasRole).toBe(false);
    });
  });

  describe('roleExists', () => {
    it('should return true if role exists', async () => {
      (prisma.roles.findUnique as jest.Mock).mockResolvedValue({ id: 1, name: 'ADMIN' });

      const exists = await roleService.roleExists(1);

      expect(exists).toBe(true);
    });

    it('should return false if role does not exist', async () => {
      (prisma.roles.findUnique as jest.Mock).mockResolvedValue(null);

      const exists = await roleService.roleExists(999);

      expect(exists).toBe(false);
    });
  });
});
