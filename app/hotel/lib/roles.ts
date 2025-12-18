/**
 * Browser-safe Role type.
 * -----------------------------------------------------------
 * Do NOT import from @prisma/client in client components,
 * because Prisma is server-only and will break bundling.
 *
 * Keep this list in sync with prisma/schema.prisma Role enum.
 */
export type Role =
  | "ADMIN"
  | "MANAGER"
  | "RECEPTION"
  | "HOUSEKEEPING"
  | "ACCOUNTING"
  | "USER"
  | "WAITER"
  | "CHEF"
  | "DELIVERY";

export const ALL_ROLES: Role[] = [
  "ADMIN",
  "MANAGER",
  "RECEPTION",
  "HOUSEKEEPING",
  "ACCOUNTING",
  "USER",
  "WAITER",
  "CHEF",
  "DELIVERY",
];
