import { PrismaClient } from "@prisma/client";

/**
 * Prisma singleton for Next.js (prevents exhausting DB connections in dev/hot-reload).
 */
declare global {
  // eslint-disable-next-line no-var
  var __prisma: PrismaClient | undefined;
}

export const prisma: PrismaClient = globalThis.__prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.__prisma = prisma;
}
