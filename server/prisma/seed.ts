import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { PERMISSIONS, ROLE_PERMISSIONS } from "../src/utils/constants";

const prisma = new PrismaClient();

async function main() {
  for (const permissionName of PERMISSIONS) {
    await prisma.permissions.upsert({
      where: { name: permissionName },
      update: {},
      create: { name: permissionName, description: `${permissionName} permission` },
    });
  }

  for (const roleName of ["ADMIN", "VENDOR", "STAFF", "CUSTOMER"] as const) {
    const role = await prisma.roles.upsert({
      where: { name: roleName },
      update: {},
      create: { name: roleName, description: `${roleName} role` },
    });

    const permissionNames = roleName === "ADMIN"
      ? [...PERMISSIONS]
      : [...ROLE_PERMISSIONS[roleName]];
    await prisma.role_permissions.deleteMany({ where: { role_id: role.id } });

    const permissions = await prisma.permissions.findMany({
      where: { name: { in: permissionNames } },
      select: { id: true },
    });
    await prisma.role_permissions.createMany({
      data: permissions.map((permission) => ({ role_id: role.id, permission_id: permission.id })),
      skipDuplicates: true,
    });
  }

  if (process.env.NODE_ENV === "development") {
    const demoPassword = await bcrypt.hash("Demo1234!", 12);
    const demoUsers = [
      { name: "Admin Demo", email: "admin@example.com", role: "ADMIN" },
      { name: "Vendor Demo", email: "vendor@example.com", role: "VENDOR" },
      { name: "Staff Demo", email: "staff@example.com", role: "STAFF" },
      { name: "Customer Demo", email: "customer@example.com", role: "CUSTOMER" },
    ];

    for (const demo of demoUsers) {
      const user = await prisma.users.upsert({
        where: { email: demo.email },
        update: {},
        create: { name: demo.name, email: demo.email, password_hash: demoPassword },
      });
      const role = await prisma.roles.findUnique({ where: { name: demo.role } });
      if (role) {
        await prisma.user_roles.upsert({
          where: { user_id_role_id: { user_id: user.id, role_id: role.id } },
          update: {},
          create: { user_id: user.id, role_id: role.id },
        });
      }
    }
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
