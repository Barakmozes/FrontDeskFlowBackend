import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { repriceBooking } from "@/services/hotel/booking";
import { errorToResponse, getAuthUser, json } from "../../../_utils";

export async function POST(req: NextRequest, ctx: { params: { id: string } }) {
  try {
    const user = getAuthUser(req);
    const booking = await repriceBooking({ prisma, user, bookingId: ctx.params.id });
    return json(booking);
  } catch (err) {
    return errorToResponse(err);
  }
}
