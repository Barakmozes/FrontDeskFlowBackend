import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkIn } from "@/services/hotel/booking";
import { errorToResponse, getAuthUser, json } from "../../../_utils";

export async function POST(req: NextRequest, ctx: { params: { id: string } }) {
  try {
    const user = getAuthUser(req);
    const body = await req.json();

    const booking = await checkIn({
      prisma,
      user,
      bookingId: ctx.params.id,
      idVerified: Boolean(body.idVerified),
      termsAccepted: Boolean(body.termsAccepted),
      depositAmount: body.depositAmount ?? null,
    });

    return json(booking);
  } catch (err) {
    return errorToResponse(err);
  }
}
