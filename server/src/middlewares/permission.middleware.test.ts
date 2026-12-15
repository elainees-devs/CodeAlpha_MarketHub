import { requirePermission, checkResourcePermission, getUserPermissions } from './permission.middleware';
import { PERMISSIONS, ROLE_PERMISSIONS } from '../utils/constants';
import { prisma } from '../utils';

jest.mock('../utils', () => {
  const actual = jest.requireActual('../utils');
  return {
    ...actual,
    prisma: {
      user_permissions: {
        findMany: jest.fn(),
      },
      role_permissions: {
        findMany: jest.fn(),
      },
      user_roles: {
        findMany: jest.fn(),
      },
    },
  };
});

describe('Permission Middleware - Step 4 Phase 1', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('requirePermission - Basic Functionality', () => {
    it('should allow ADMIN user with any permission', async () => {
      const mockNext = jest.fn();
      const mockReq = {
        user: { id: 1, name: 'Admin', email: 'admin@test.com', roles: [] },
        params: {},
      } as any;

      (prisma.user_roles.findMany as jest.Mock).mockResolvedValue([
        {
          roles: {
            role_permissions: [{ permissions: { name: 'CREATE_PRODUCT' } }],
          },
        },
      ]);
      (prisma.user_permissions.findMany as jest.Mock).mockResolvedValue([]);

      const middleware = requirePermission(['CREATE_PRODUCT']);
      await middleware(mockReq, {} as any, mockNext);

      expect(mockNext).toHaveBeenCalledWith();
    });

    it('should block CUSTOMER without CREATE_PRODUCT permission', async () => {
      const mockNext = jest.fn();
      const mockReq = {
        user: { id: 2, name: 'Customer', email: 'customer@test.com', roles: [] },
        params: {},
      } as any;

      (prisma.user_roles.findMany as jest.Mock).mockResolvedValue([
        {
          roles: {
            role_permissions: [{ permissions: { name: 'READ_PRODUCT' } }],
          },
        },
      ]);
      (prisma.user_permissions.findMany as jest.Mock).mockResolvedValue([]);

      const middleware = requirePermission(['CREATE_PRODUCT']);
      await middleware(mockReq, {} as any, mockNext);

      expect(mockNext).toHaveBeenCalledWith(expect.any(Error));
    });

    it('should allow VENDOR to CREATE_PRODUCT', async () => {
      const mockNext = jest.fn();
      const mockReq = {
        user: { id: 3, name: 'Vendor', email: 'vendor@test.com', roles: [] },
        params: {},
      } as any;

      (prisma.user_roles.findMany as jest.Mock).mockResolvedValue([
        {
          roles: {
            role_permissions: [
              { permissions: { name: 'CREATE_PRODUCT' } },
              { permissions: { name: 'UPDATE_PRODUCT' } },
            ],
          },
        },
      ]);
      (prisma.user_permissions.findMany as jest.Mock).mockResolvedValue([]);

      const middleware = requirePermission(['CREATE_PRODUCT']);
      await middleware(mockReq, {} as any, mockNext);

      expect(mockNext).toHaveBeenCalledWith();
    });

    it('should allow direct user permissions (bypass role)', async () => {
      const mockNext = jest.fn();
      const mockReq = {
        user: { id: 4, name: 'User', email: 'user@test.com', roles: [] },
        params: {},
      } as any;

      (prisma.user_roles.findMany as jest.Mock).mockResolvedValue([]);
      (prisma.user_permissions.findMany as jest.Mock).mockResolvedValue([
        { permissions: { name: 'CREATE_PRODUCT' } },
      ]);

      const middleware = requirePermission(['CREATE_PRODUCT']);
      await middleware(mockReq, {} as any, mockNext);

      expect(mockNext).toHaveBeenCalledWith();
    });

    it('should handle multiple permissions (OR logic)', async () => {
      const mockNext = jest.fn();
      const mockReq = {
        user: { id: 5, name: 'User', email: 'user@test.com', roles: [] },
        params: {},
      } as any;

      (prisma.user_roles.findMany as jest.Mock).mockResolvedValue([
        {
          roles: {
            role_permissions: [{ permissions: { name: 'READ_PRODUCT' } }],
          },
        },
      ]);
      (prisma.user_permissions.findMany as jest.Mock).mockResolvedValue([]);

      const middleware = requirePermission(['CREATE_PRODUCT', 'READ_PRODUCT']);
      await middleware(mockReq, {} as any, mockNext);

      expect(mockNext).toHaveBeenCalledWith();
    });
  });

  describe('requirePermission - Error Handling', () => {
    it('should handle missing user', async () => {
      const mockNext = jest.fn();
      const mockReq = { user: undefined, params: {} } as any;

      const middleware = requirePermission(['CREATE_PRODUCT']);
      await middleware(mockReq, {} as any, mockNext);

      expect(mockNext).toHaveBeenCalledWith(expect.any(Error));
    });

    it('should handle database errors', async () => {
      const mockNext = jest.fn();
      const mockReq = {
        user: { id: 6, name: 'User', email: 'user@test.com', roles: [] },
        params: {},
      } as any;

      (prisma.user_roles.findMany as jest.Mock).mockRejectedValue(
        new Error('DB error')
      );

      const middleware = requirePermission(['CREATE_PRODUCT']);
      await middleware(mockReq, {} as any, mockNext);

      expect(mockNext).toHaveBeenCalledWith(expect.any(Error));
    });
  });

  describe('checkResourcePermission - Ownership Verification', () => {
    it('should block non-owner from updating resource', async () => {
      const mockNext = jest.fn();
      const mockReq = {
        user: { id: 8, name: 'Vendor', email: 'vendor@test.com', roles: [] },
        params: { id: 'product-456' },
      } as any;

      const ownerCheck = jest.fn().mockResolvedValue(false);

      (prisma.user_roles.findMany as jest.Mock).mockResolvedValue([
        {
          roles: {
            role_permissions: [{ permissions: { name: 'UPDATE_PRODUCT' } }],
          },
        },
      ]);
      (prisma.user_permissions.findMany as jest.Mock).mockResolvedValue([]);

      const middleware = checkResourcePermission('UPDATE', 'PRODUCT', ownerCheck);
      await middleware(mockReq, {} as any, mockNext);

      expect(mockNext).toHaveBeenCalledWith(expect.any(Error));
    });

    it('should block user without base permission', async () => {
      const mockNext = jest.fn();
      const mockReq = {
        user: { id: 10, name: 'Customer', email: 'customer@test.com', roles: [] },
        params: { id: 'product-789' },
      } as any;

      const ownerCheck = jest.fn();

      (prisma.user_roles.findMany as jest.Mock).mockResolvedValue([
        {
          roles: {
            role_permissions: [
              { permissions: { name: 'READ_PRODUCT' } },
            ],
          },
        },
      ]);
      (prisma.user_permissions.findMany as jest.Mock).mockResolvedValue([]);

      const middleware = checkResourcePermission('UPDATE', 'PRODUCT', ownerCheck);
      await middleware(mockReq, {} as any, mockNext);

      expect(mockNext).toHaveBeenCalledWith(expect.any(Error));
      expect(ownerCheck).not.toHaveBeenCalled();
    });

    it('should handle missing resource ID', async () => {
      const mockNext = jest.fn();
      const mockReq = {
        user: { id: 9, name: 'Vendor', email: 'vendor@test.com', roles: [] },
        params: {},
      } as any;

      const ownerCheck = jest.fn();

      (prisma.user_roles.findMany as jest.Mock).mockResolvedValue([
        {
          roles: {
            role_permissions: [{ permissions: { name: 'UPDATE_PRODUCT' } }],
          },
        },
      ]);
      (prisma.user_permissions.findMany as jest.Mock).mockResolvedValue([]);

      const middleware = checkResourcePermission('UPDATE', 'PRODUCT', ownerCheck);
      await middleware(mockReq, {} as any, mockNext);

      expect(mockNext).toHaveBeenCalledWith(expect.any(Error));
      expect(ownerCheck).not.toHaveBeenCalled();
    });
  });

  describe('getUserPermissions - Permission Resolution', () => {
    it('should return permissions for a user with role', async () => {
      (prisma.user_roles.findMany as jest.Mock).mockResolvedValue([
        {
          roles: {
            role_permissions: [
              { permissions: { name: 'CREATE_PRODUCT' } },
              { permissions: { name: 'UPDATE_PRODUCT' } },
            ],
          },
        },
      ]);
      (prisma.user_permissions.findMany as jest.Mock).mockResolvedValue([]);

      const permissions = await getUserPermissions(1);

      expect(Array.isArray(permissions)).toBe(true);
      expect(permissions.length).toBeGreaterThan(0);
      expect(permissions).toContain('CREATE_PRODUCT');
      expect(permissions).toContain('UPDATE_PRODUCT');
    });

    it('should include direct user permissions', async () => {
      (prisma.user_roles.findMany as jest.Mock).mockResolvedValue([]);
      (prisma.user_permissions.findMany as jest.Mock).mockResolvedValue([
        { permissions: { name: 'CREATE_PRODUCT' } },
        { permissions: { name: 'DELETE_PRODUCT' } },
      ]);

      const permissions = await getUserPermissions(2);

      expect(permissions).toContain('CREATE_PRODUCT');
      expect(permissions).toContain('DELETE_PRODUCT');
    });

    it('should combine role and direct permissions', async () => {
      (prisma.user_roles.findMany as jest.Mock).mockResolvedValue([
        {
          roles: {
            role_permissions: [{ permissions: { name: 'READ_PRODUCT' } }],
          },
        },
      ]);
      (prisma.user_permissions.findMany as jest.Mock).mockResolvedValue([
        { permissions: { name: 'CREATE_PRODUCT' } },
      ]);

      const permissions = await getUserPermissions(3);

      expect(permissions).toContain('READ_PRODUCT');
      expect(permissions).toContain('CREATE_PRODUCT');
    });
  });

  describe('Permission System Constants Validation', () => {
    it('should have all expected permissions defined', () => {
      const expectedPermissions = [
        'CREATE_PRODUCT',
        'READ_PRODUCT',
        'UPDATE_PRODUCT',
        'DELETE_PRODUCT',
        'VIEW_ORDERS',
        'CREATE_ORDER',
      ];

      expectedPermissions.forEach((perm) => {
        expect(PERMISSIONS).toContain(perm);
      });
    });

    it('should have ROLE_PERMISSIONS mapping for all roles', () => {
      const roles = ['ADMIN', 'VENDOR', 'STAFF', 'CUSTOMER'];

      roles.forEach((role) => {
        expect(ROLE_PERMISSIONS).toHaveProperty(role);
        expect(Array.isArray(ROLE_PERMISSIONS[role as keyof typeof ROLE_PERMISSIONS])).toBe(
          true
        );
      });
    });

    it('ADMIN should have more permissions than CUSTOMER', () => {
      const adminPerms = ROLE_PERMISSIONS['ADMIN'].length;
      const customerPerms = ROLE_PERMISSIONS['CUSTOMER'].length;

      expect(adminPerms).toBeGreaterThan(customerPerms);
    });

    it('CUSTOMER should not have destructive permissions', () => {
      const customerPerms = ROLE_PERMISSIONS['CUSTOMER'];

      expect(customerPerms).not.toContain('DELETE_PRODUCT');
      expect(customerPerms).not.toContain('DELETE_USER');
    });

    it('VENDOR should have product management permissions', () => {
      const vendorPerms = ROLE_PERMISSIONS['VENDOR'];

      expect(vendorPerms).toContain('CREATE_PRODUCT');
      expect(vendorPerms).toContain('UPDATE_PRODUCT');
      expect(vendorPerms).toContain('DELETE_PRODUCT');
    });

    it('STAFF should have read and limited update permissions', () => {
      const staffPerms = ROLE_PERMISSIONS['STAFF'];

      expect(staffPerms).toContain('READ_PRODUCT');
      expect(staffPerms).toContain('VIEW_ORDERS');
      expect(staffPerms).not.toContain('DELETE_PRODUCT');
      expect(staffPerms).not.toContain('DELETE_USER');
    });
  });
});
