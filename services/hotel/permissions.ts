import { Permission, Role } from "@prisma/client";
import type { DBClient } from "./db";
import { HotelError } from "./errors";

export type AuthUser = { email: string; role: Role };

export async function getRolePermissions(prisma: DBClient, role: Role): Promise<Set<Permission>> {
  const rows = await prisma.rolePermission.findMany({ where: { role } });
  return new Set(rows.map((r) => r.permission));
}

export async function assertPermission(prisma: DBClient, user: AuthUser | null, permission: Permission): Promise<void> {
  if (!user) throw new HotelError("FORBIDDEN", "Not authenticated");
  // Admin shortcut
  if (user.role === Role.ADMIN) return;

  const perms = await getRolePermissions(prisma, user.role);
  if (!perms.has(permission)) {
    throw new HotelError("FORBIDDEN", `Missing permission: ${permission}`, { role: user.role });
  }
}
