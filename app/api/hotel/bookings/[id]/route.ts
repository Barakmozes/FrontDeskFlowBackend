import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { getBooking, updateBooking } from "@/services/hotel/booking";
import { errorToResponse, getAuthUser, json } from "../../_utils";

export async function GET(req: NextRequest, ctx: { params: { id: string } }) {
  try {
    const user = getAuthUser(req);
    const booking = await getBooking({ prisma, user, bookingId: ctx.params.id });
    return json(booking);
  } catch (err) {
    return errorToResponse(err);
  }
}

export async function PATCH(req: NextRequest, ctx: { params: { id: string } }) {
  try {
    const user = getAuthUser(req);
    const body = await req.json();

    const booking = await updateBooking({
      prisma,
      user,
      bookingId: ctx.params.id,
      patch: {
        ...(body.checkIn ? { checkIn: new Date(body.checkIn) } : {}),
        ...(body.checkOut ? { checkOut: new Date(body.checkOut) } : {}),
        ...(body.adults != null ? { adults: Number(body.adults) } : {}),
        ...(body.children != null ? { children: Number(body.children) } : {}),
        ...(body.internalNotes !== undefined ? { internalNotes: body.internalNotes } : {}),
        ...(body.guestNotes !== undefined ? { guestNotes: body.guestNotes } : {}),
        ...(body.ratePlanId !== undefined ? { ratePlanId: body.ratePlanId } : {}),
        ...(body.cancellationPolicyId !== undefined ? { cancellationPolicyId: body.cancellationPolicyId } : {}),
        ...(body.discountType !== undefined ? { discountType: body.discountType } : {}),
        ...(body.discountValue !== undefined ? { discountValue: body.discountValue } : {}),
      },
    });

    return json(booking);
  } catch (err) {
    return errorToResponse(err);
  }
}
