import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { searchAvailability } from "@/services/hotel/availability";
import { errorToResponse, json } from "../_utils";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const data = await searchAvailability(prisma, {
      checkIn: new Date(body.checkIn),
      checkOut: new Date(body.checkOut),
      adults: Number(body.adults ?? 1),
      children: Number(body.children ?? 0),
      roomTypeId: body.roomTypeId ?? null,
      amenityIds: body.amenityIds ?? null,
      accessibilityTags: body.accessibilityTags ?? null,
      minTotal: body.minTotal ?? null,
      maxTotal: body.maxTotal ?? null,
      areaId: body.areaId ?? null,
    });

    return json(data);
  } catch (err) {
    return errorToResponse(err);
  }
}
