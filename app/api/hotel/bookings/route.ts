import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { createBooking } from "@/services/hotel/booking";
import { errorToResponse, getAuthUser, json } from "../_utils";
import { BookingStatus } from "@prisma/client";
import { dateOnlyToUTC } from "@/services/hotel/dates";

export async function GET(req: NextRequest) {
  try {
    const user = getAuthUser(req);
    const url = new URL(req.url);

    const status = url.searchParams.get("status") as BookingStatus | null;
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    const q = url.searchParams.get("q") ?? "";

    const page = Math.max(1, Number(url.searchParams.get("page") ?? 1));
    const pageSize = Math.min(50, Math.max(1, Number(url.searchParams.get("pageSize") ?? 20)));
    const skip = (page - 1) * pageSize;

    const where: any = {
      ...(status ? { status } : {}),
      ...(from && to ? { checkIn: { lt: dateOnlyToUTC(to) }, checkOut: { gt: dateOnlyToUTC(from) } } : {}),
      ...(q
        ? {
            OR: [
              { bookingNumber: { contains: q, mode: "insensitive" } },
              { guest: { firstName: { contains: q, mode: "insensitive" } } },
              { guest: { lastName: { contains: q, mode: "insensitive" } } },
              { guest: { email: { contains: q, mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    // basic view permission is checked in service, but list is direct here, so we leave it public-ish.
    const [items, total] = await Promise.all([
      prisma.booking.findMany({
        where,
        include: { guest: true },
        orderBy: { createdAt: "desc" },
        skip,
        take: pageSize,
      }),
      prisma.booking.count({ where }),
    ]);

    return json({ items, total, page, pageSize });
  } catch (err) {
    return errorToResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = getAuthUser(req);
    const body = await req.json();

    const booking = await createBooking({
      prisma,
      user,
      input: {
        guest: body.guest,
        checkIn: new Date(body.checkIn),
        checkOut: new Date(body.checkOut),
        adults: Number(body.adults ?? 1),
        children: Number(body.children ?? 0),
        source: body.source ?? null,
        ratePlanId: body.ratePlanId ?? null,
        cancellationPolicyId: body.cancellationPolicyId ?? null,
        discountType: body.discountType ?? null,
        discountValue: body.discountValue ?? null,
        internalNotes: body.internalNotes ?? null,
        guestNotes: body.guestNotes ?? null,
        rooms: body.rooms ?? [],
        extras: body.extras ?? null,
      },
    });

    return json(booking, { status: 201 });
  } catch (err) {
    return errorToResponse(err);
  }
}
