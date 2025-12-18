import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { getRoomBoard } from "@/services/hotel/booking";
import { errorToResponse, getAuthUser, json } from "../_utils";
import { dateOnlyToUTC } from "@/services/hotel/dates";
import { RoomStatus } from "@prisma/client";

export async function GET(req: NextRequest) {
  try {
    const user = getAuthUser(req);
    const url = new URL(req.url);
    const start = url.searchParams.get("start");
    const end = url.searchParams.get("end");
    if (!start || !end) {
      return json({ error: { code: "VALIDATION_ERROR", message: "start and end are required (YYYY-MM-DD)" } }, { status: 400 });
    }

    const areaId = url.searchParams.get("areaId");
    const roomTypeId = url.searchParams.get("roomTypeId");
    const roomStatus = url.searchParams.get("roomStatus") as RoomStatus | null;

    const data = await getRoomBoard({
      prisma,
      user,
      rangeStart: dateOnlyToUTC(start),
      rangeEnd: dateOnlyToUTC(end),
      areaId: areaId ?? null,
      roomTypeId: roomTypeId ?? null,
      roomStatus: roomStatus ?? null,
    });

    return json(data);
  } catch (err) {
    return errorToResponse(err);
  }
}
