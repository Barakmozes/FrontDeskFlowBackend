import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkOut } from "@/services/hotel/booking";
import { errorToResponse, getAuthUser, json } from "../../../_utils";

export async function POST(req: NextRequest, ctx: { params: { id: string } }) {
  try {
    const user = getAuthUser(req);
    const body = await req.json();

    const result = await checkOut({
      prisma,
      user,
      bookingId: ctx.params.id,
      allowOpenBalance: Boolean(body.allowOpenBalance),
      damageReport: body.damageReport ?? null,
      minibarCharge: body.minibarCharge ?? null,
    });

    return json(result);
  } catch (err) {
    return errorToResponse(err);
  }
}
