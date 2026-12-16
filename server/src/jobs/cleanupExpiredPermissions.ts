import dotenv from "dotenv";

dotenv.config();

const { prisma } = require("../utils") as typeof import("../utils");
const { permissionService } = require("../services/permission.service") as typeof import("../services/permission.service");
const logger = require("../utils/winstolLogger").default as typeof import("../utils/winstolLogger").default;

export async function runExpiredPermissionCleanup(): Promise<void> {
  try {
    const result = await permissionService.cleanupExpiredPermissions();
    logger.info("expired_permission_cleanup_completed", result);
  } catch (error) {
    logger.error("expired_permission_cleanup_failed", {
      error: (error as Error).message,
    });
    throw error;
  }
}

async function main(): Promise<void> {
  try {
    await runExpiredPermissionCleanup();
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error("Expired permission cleanup failed", error);
    process.exitCode = 1;
  });
}
