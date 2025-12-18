import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { cancelBooking } from "@/services/hotel/booking";
import { errorToResponse, getAuthUser, json } from "../../../_utils";

export async function POST(req: NextRequest, ctx: { params: { id: string } }) {
  try {
    const user = getAuthUser(req);
    const body = await req.json().catch(() => ({}));
    const booking = await cancelBooking({ prisma, user, bookingId: ctx.params.id, reason: body.reason ?? null });
    return json(booking);
  } catch (err) {
    return errorToResponse(err);
  }
}
