import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { errorToResponse, getAuthUser, json } from "../_utils";
import { assertPermission } from "@/services/hotel/permissions";
import { Permission, UnitKind } from "@prisma/client";

export async function GET(req: NextRequest) {
  try {
    const user = getAuthUser(req);
    await assertPermission(prisma, user, Permission.HOTEL_VIEW);

    const [areas, roomTypes, rooms, amenities, ratePlans, policies] = await Promise.all([
      prisma.area.findMany({ orderBy: { name: "asc" } }),
      prisma.roomType.findMany({ orderBy: { name: "asc" } }),
      prisma.table.findMany({ where: { kind: UnitKind.ROOM }, orderBy: { tableNumber: "asc" } }),
      prisma.amenity.findMany({ orderBy: { name: "asc" } }),
      prisma.ratePlan.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
      prisma.cancellationPolicy.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    ]);

    return json({ areas, roomTypes, rooms, amenities, ratePlans, policies });
  } catch (err) {
    return errorToResponse(err);
  }
}
