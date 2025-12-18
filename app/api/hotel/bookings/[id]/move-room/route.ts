import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { moveRoom } from "@/services/hotel/booking";
import { errorToResponse, getAuthUser, json } from "../../../_utils";

export async function POST(req: NextRequest, ctx: { params: { id: string } }) {
  try {
    const user = getAuthUser(req);
    const body = await req.json();
    const booking = await moveRoom({
      prisma,
      user,
      bookingRoomId: body.bookingRoomId,
      toRoomId: body.toRoomId,
      reason: body.reason,
    });
    return json(booking);
  } catch (err) {
    return errorToResponse(err);
  }
}
