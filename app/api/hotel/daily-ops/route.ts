import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { getDailyOps } from "@/services/hotel/booking";
import { errorToResponse, getAuthUser, json } from "../_utils";
import { dateOnlyToUTC } from "@/services/hotel/dates";

export async function GET(req: NextRequest) {
  try {
    const user = getAuthUser(req);
    const url = new URL(req.url);
    const dateStr = url.searchParams.get("date"); // YYYY-MM-DD
    const date = dateStr ? dateOnlyToUTC(dateStr) : new Date();
    const data = await getDailyOps({ prisma, user, date });
    return json(data);
  } catch (err) {
    return errorToResponse(err);
  }
}
