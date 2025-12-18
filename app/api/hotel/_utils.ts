import { NextRequest, NextResponse } from "next/server";
import { Role } from "@prisma/client";
import type { AuthUser } from "@/services/hotel/permissions";
import { HotelError } from "@/services/hotel/errors";

/**
 * Very small auth helper.
 * -----------------------------------------------------------
 * Replace this with next-auth / your auth provider.
 *
 * For now it reads:
 *   x-user-email: user@example.com
 *   x-user-role: ADMIN | MANAGER | ...
 */
export function getAuthUser(req: NextRequest): AuthUser | null {
  const email = req.headers.get("x-user-email");
  const role = req.headers.get("x-user-role") as Role | null;

  if (!email || !role) return null;
  return { email, role };
}

export function json(data: unknown, init?: ResponseInit) {
  return NextResponse.json(data, init);
}

export function errorToResponse(err: unknown) {
  if (err instanceof HotelError) {
    const status =
      err.code === "FORBIDDEN" ? 403 :
      err.code === "NOT_FOUND" ? 404 :
      err.code === "CONFLICT" ? 409 :
      err.code === "VALIDATION_ERROR" ? 400 :
      err.code === "BAD_STATE" ? 409 :
      500;

    return json({ error: { code: err.code, message: err.message, details: err.details } }, { status });
  }

  return json({ error: { code: "INTERNAL", message: "Unexpected error", details: String(err) } }, { status: 500 });
}
