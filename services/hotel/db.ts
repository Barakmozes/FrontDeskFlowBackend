import { Prisma, PrismaClient } from "@prisma/client";

/**
 * Prisma "DB client" type that works for both:
 * - PrismaClient (normal)
 * - Prisma.TransactionClient (inside prisma.$transaction callback)
 */
export type DBClient = PrismaClient | Prisma.TransactionClient;
