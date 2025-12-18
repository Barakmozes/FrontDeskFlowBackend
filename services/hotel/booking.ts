import {
  BookingSource,
  BookingStatus,
  ChargeType,
  DiscountType,
  Permission,
  Prisma,
  PrismaClient,
  RoomStatus,
  TaskPriority,
  TaskStatus,
  TaskType,
  UnitKind,
} from "@prisma/client";
import type { DBClient } from "./db";
import { eachNightUTC, startOfDayUTC, toISODate } from "./dates";
import { HotelError } from "./errors";
import { assertPermission, AuthUser } from "./permissions";
import { getOrCreateFolio, getFolioSummary, issueInvoice } from "./billing";
import { quoteStay } from "./pricing";

/** -------------------------------------------------------------------------
 * Helpers
 * --------------------------------------------------------------------------*/
function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

async function generateBookingNumber(db: DBClient): Promise<string> {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const rand = String(Math.floor(Math.random() * 100000)).padStart(5, "0");
  const candidate = `BK-${y}${m}${d}-${rand}`;
  const exists = await db.booking.findUnique({ where: { bookingNumber: candidate } });
  if (!exists) return candidate;
  return generateBookingNumber(db);
}

async function ensureRoomIsHotelRoom(db: DBClient, roomId: string) {
  const room = await db.table.findUnique({ where: { id: roomId } });
  if (!room) throw new HotelError("NOT_FOUND", "Room not found", { roomId });
  if (room.kind !== UnitKind.ROOM) throw new HotelError("VALIDATION_ERROR", "Selected unit is not a room", { roomId });
  return room;
}

async function ensureNoDoubleBooking(db: DBClient, params: { roomId: string; startDate: Date; endDate: Date; ignoreBookingId?: string }) {
  const { roomId, startDate, endDate, ignoreBookingId } = params;

  const conflicts = await db.bookingRoom.findFirst({
    where: {
      roomId,
      startDate: { lt: endDate },
      endDate: { gt: startDate },
      booking: {
        status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN] },
        ...(ignoreBookingId ? { NOT: { id: ignoreBookingId } } : {}),
      },
    },
    select: { id: true, bookingId: true },
  });

  if (conflicts) {
    throw new HotelError("CONFLICT", "Room is not available for the selected dates", {
      roomId,
      conflictBookingId: conflicts.bookingId,
      conflictBookingRoomId: conflicts.id,
    });
  }
}

async function ensureRoomTypeHasInventory(db: DBClient, params: { roomTypeId: string; startDate: Date; endDate: Date; quantity: number }) {
  const { roomTypeId, startDate, endDate, quantity } = params;
  const totalRooms = await db.table.count({ where: { kind: UnitKind.ROOM, roomTypeId } });

  const nights = eachNightUTC(startOfDayUTC(startDate), startOfDayUTC(endDate));
  if (!nights.length) throw new HotelError("VALIDATION_ERROR", "Invalid date range");

  const allocations = await db.bookingRoom.findMany({
    where: {
      roomTypeId,
      startDate: { lt: endDate },
      endDate: { gt: startDate },
      booking: { status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN] } },
    },
    select: { startDate: true, endDate: true },
  });

  const minAvailable = nights.reduce((min, night) => {
    const booked = allocations.reduce((acc, a) => {
      const aStart = startOfDayUTC(a.startDate);
      const aEnd = startOfDayUTC(a.endDate);
      return aStart < new Date(night.getTime() + 24 * 3600 * 1000) && aEnd > night ? acc + 1 : acc;
    }, 0);

    const available = Math.max(0, totalRooms - booked);
    return Math.min(min, available);
  }, Infinity);

  if (!Number.isFinite(minAvailable) || minAvailable < quantity) {
    throw new HotelError("CONFLICT", "Not enough inventory for selected room type", {
      roomTypeId,
      required: quantity,
      available: Number.isFinite(minAvailable) ? minAvailable : 0,
    });
  }
}

/** -------------------------------------------------------------------------
 * Types
 * --------------------------------------------------------------------------*/
export type UpsertGuestInput = {
  id?: string | null;
  firstName: string;
  lastName: string;
  email?: string | null;
  phone?: string | null;
  idNumber?: string | null;
  nationality?: string | null;
  notes?: string | null;
};

export type BookingRoomSelection = {
  // Provide a room to lock it now (manual assignment)
  roomId?: string | null;

  // Always required
  roomTypeId: string;

  adults?: number | null;
  children?: number | null;

  accessibilityRequired?: boolean | null;
  requestedAccessibilityTags?: string[] | null;
};

export type CreateBookingInput = {
  guest: UpsertGuestInput;

  checkIn: Date;
  checkOut: Date;

  adults: number;
  children: number;

  source?: BookingSource | null;

  ratePlanId?: string | null;
  cancellationPolicyId?: string | null;

  discountType?: DiscountType | null;
  discountValue?: number | null;

  internalNotes?: string | null;
  guestNotes?: string | null;

  rooms: BookingRoomSelection[];

  extras?: Array<{
    description: string;
    quantity: number;
    unitPrice: number;
    serviceDate?: Date | null;
  }> | null;
};

/** -------------------------------------------------------------------------
 * Internal operations that require an existing transaction
 * --------------------------------------------------------------------------*/
async function repriceBookingTx(tx: Prisma.TransactionClient, params: { user: AuthUser | null; bookingId: string }) {
  const { bookingId, user } = params;

  // Permission already checked in wrapper (or caller)
  const booking = await tx.booking.findUnique({
    where: { id: bookingId },
    include: { rooms: true, folio: true },
  });
  if (!booking) throw new HotelError("NOT_FOUND", "Booking not found", { bookingId });

  if ([BookingStatus.CANCELLED, BookingStatus.NO_SHOW, BookingStatus.CHECKED_OUT].includes(booking.status)) {
    throw new HotelError("BAD_STATE", `Cannot reprice a ${booking.status} booking`);
  }

  const folio = await getOrCreateFolio(tx, booking.id);

  // Remove computed lines + nights
  await tx.folioLine.deleteMany({
    where: {
      folioId: folio.id,
      OR: [
        { type: { in: [ChargeType.ROOM_NIGHT, ChargeType.TAX, ChargeType.FEE, ChargeType.DISCOUNT] } },
        { bookingNightId: { not: null } },
      ],
    },
  });

  await tx.bookingNight.deleteMany({
    where: { bookingRoom: { bookingId: booking.id } },
  });

  // Recreate nights + computed lines
  let totalNightsSubtotal = 0;
  for (const br of booking.rooms) {
    const quote = await quoteStay({
      prisma: tx,
      roomTypeId: br.roomTypeId,
      checkIn: br.startDate,
      checkOut: br.endDate,
      ratePlanId: booking.ratePlanId,
    });

    totalNightsSubtotal += quote.totals.nightsSubtotal;

    for (const n of quote.nights) {
      const night = await tx.bookingNight.create({
        data: {
          bookingRoomId: br.id,
          date: n.date,
          baseRate: n.baseRate,
          rateAfterRules: n.rateAfterRules,
          finalRate: n.finalRate,
          taxAmount: n.taxAmount,
          feeAmount: n.feeAmount,
        },
      });

      await tx.folioLine.create({
        data: {
          folioId: folio.id,
          type: ChargeType.ROOM_NIGHT,
          description: `Room night (${toISODate(n.date)})`,
          quantity: 1,
          unitPrice: n.finalRate,
          amount: n.finalRate,
          serviceDate: n.date,
          bookingNightId: night.id,
          createdByUserEmail: user?.email ?? undefined,
        },
      });

      if (n.taxAmount > 0) {
        await tx.folioLine.create({
          data: {
            folioId: folio.id,
            type: ChargeType.TAX,
            description: `Tax (${toISODate(n.date)})`,
            quantity: 1,
            unitPrice: n.taxAmount,
            amount: n.taxAmount,
            serviceDate: n.date,
            bookingNightId: night.id,
            createdByUserEmail: user?.email ?? undefined,
          },
        });
      }

      if (n.feeAmount > 0) {
        await tx.folioLine.create({
          data: {
            folioId: folio.id,
            type: ChargeType.FEE,
            description: `Fee (${toISODate(n.date)})`,
            quantity: 1,
            unitPrice: n.feeAmount,
            amount: n.feeAmount,
            serviceDate: n.date,
            bookingNightId: night.id,
            createdByUserEmail: user?.email ?? undefined,
          },
        });
      }
    }

    const perNightFeeSum = quote.nights.reduce((a, x) => a + x.feeAmount, 0);
    const perStayFee = Math.round((quote.totals.feesTotal - perNightFeeSum) * 100) / 100;
    if (perStayFee > 0) {
      await tx.folioLine.create({
        data: {
          folioId: folio.id,
          type: ChargeType.FEE,
          description: `Fee (per stay)`,
          quantity: 1,
          unitPrice: perStayFee,
          amount: perStayFee,
          serviceDate: startOfDayUTC(booking.checkIn),
          createdByUserEmail: user?.email ?? undefined,
        },
      });
    }
  }

  // Discount line (booking-level)
  if (booking.discountType && booking.discountValue) {
    let discountAmount = 0;
    if (booking.discountType === DiscountType.PERCENT) discountAmount = totalNightsSubtotal * (booking.discountValue / 100);
    else discountAmount = booking.discountValue;

    discountAmount = Math.round(discountAmount * 100) / 100;
    if (discountAmount > 0) {
      await tx.folioLine.create({
        data: {
          folioId: folio.id,
          type: ChargeType.DISCOUNT,
          description: `Discount`,
          quantity: 1,
          unitPrice: -discountAmount,
          amount: -discountAmount,
          serviceDate: startOfDayUTC(booking.checkIn),
          createdByUserEmail: user?.email ?? undefined,
        },
      });
    }
  }

  return tx.booking.findUnique({
    where: { id: booking.id },
    include: {
      guest: true,
      rooms: { include: { room: true, roomType: true, nights: true } },
      folio: { include: { lines: true, payments: true, invoices: true } },
    },
  });
}

async function assignRoomTx(tx: Prisma.TransactionClient, params: { user: AuthUser | null; bookingRoomId: string; roomId?: string | null }) {
  const { user, bookingRoomId, roomId } = params;

  const br = await tx.bookingRoom.findUnique({
    where: { id: bookingRoomId },
    include: { booking: true, roomType: true },
  });
  if (!br) throw new HotelError("NOT_FOUND", "BookingRoom not found", { bookingRoomId });

  if ([BookingStatus.CANCELLED, BookingStatus.NO_SHOW, BookingStatus.CHECKED_OUT].includes(br.booking.status)) {
    throw new HotelError("BAD_STATE", `Cannot assign room for booking status ${br.booking.status}`);
  }

  // Manual assignment to specific room
  if (roomId) {
    const room = await ensureRoomIsHotelRoom(tx, roomId);

    if (room.roomTypeId && room.roomTypeId !== br.roomTypeId) {
      throw new HotelError("VALIDATION_ERROR", "Room type mismatch", { roomId, roomTypeId: br.roomTypeId });
    }

    await ensureNoDoubleBooking(tx, { roomId, startDate: br.startDate, endDate: br.endDate, ignoreBookingId: br.bookingId });

    await tx.bookingRoom.update({
      where: { id: br.id },
      data: {
        roomId,
        assignedAt: new Date(),
        assignedByUserEmail: user?.email ?? undefined,
      },
    });

    return br.bookingId;
  }

  // Auto assignment
  const candidates = await tx.table.findMany({
    where: {
      kind: UnitKind.ROOM,
      roomTypeId: br.roomTypeId,
      roomStatus: { notIn: [RoomStatus.OUT_OF_ORDER, RoomStatus.MAINTENANCE] },
    },
    orderBy: { tableNumber: "asc" },
  });

  const requestedTags = br.requestedAccessibilityTags ?? [];
  const filtered = candidates.filter((c) => {
    if (!br.accessibilityRequired && !requestedTags.length) return true;
    const tags = new Set([...(c.accessibilityTags ?? []), ...(br.roomType.accessibilityTags ?? [])]);
    return requestedTags.every((t) => tags.has(t));
  });

  for (const room of filtered) {
    try {
      await ensureNoDoubleBooking(tx, { roomId: room.id, startDate: br.startDate, endDate: br.endDate, ignoreBookingId: br.bookingId });
      await tx.bookingRoom.update({
        where: { id: br.id },
        data: { roomId: room.id, assignedAt: new Date(), assignedByUserEmail: user?.email ?? undefined },
      });
      return br.bookingId;
    } catch (e) {
      // try next room
    }
  }

  throw new HotelError("CONFLICT", "No available rooms for auto-allocation", {
    bookingRoomId,
    roomTypeId: br.roomTypeId,
  });
}

/** -------------------------------------------------------------------------
 * Public API
 * --------------------------------------------------------------------------*/
export async function createBooking(params: { prisma: PrismaClient; user: AuthUser | null; input: CreateBookingInput }) {
  const { prisma, input, user } = params;
  await assertPermission(prisma, user, Permission.HOTEL_EDIT);

  const checkIn = startOfDayUTC(input.checkIn);
  const checkOut = startOfDayUTC(input.checkOut);
  if (!(checkIn < checkOut)) throw new HotelError("VALIDATION_ERROR", "checkIn must be before checkOut");

  const adults = clamp(input.adults, 1, 20);
  const children = clamp(input.children ?? 0, 0, 20);

  const rooms = input.rooms?.length ? input.rooms : [];
  if (!rooms.length) throw new HotelError("VALIDATION_ERROR", "At least one room (or room type) is required");

  // Validate inventory in advance (fast precheck)
  const roomTypeCounts = rooms.reduce<Record<string, number>>((acc, r) => {
    acc[r.roomTypeId] = (acc[r.roomTypeId] ?? 0) + 1;
    return acc;
  }, {});

  return prisma.$transaction(
    async (tx) => {
      // 1) Guest upsert (by id, else by email, else create)
      let guestId: string;
      if (input.guest.id) {
        const g = await tx.guest.update({
          where: { id: input.guest.id },
          data: {
            firstName: input.guest.firstName,
            lastName: input.guest.lastName,
            email: input.guest.email ?? undefined,
            phone: input.guest.phone ?? undefined,
            idNumber: input.guest.idNumber ?? undefined,
            nationality: input.guest.nationality ?? undefined,
            notes: input.guest.notes ?? undefined,
          },
        });
        guestId = g.id;
      } else if (input.guest.email) {
        const existing = await tx.guest.findFirst({ where: { email: input.guest.email } });
        if (existing) {
          const g = await tx.guest.update({
            where: { id: existing.id },
            data: {
              firstName: input.guest.firstName,
              lastName: input.guest.lastName,
              phone: input.guest.phone ?? undefined,
              idNumber: input.guest.idNumber ?? undefined,
              nationality: input.guest.nationality ?? undefined,
              notes: input.guest.notes ?? undefined,
            },
          });
          guestId = g.id;
        } else {
          const g = await tx.guest.create({
            data: {
              firstName: input.guest.firstName,
              lastName: input.guest.lastName,
              email: input.guest.email,
              phone: input.guest.phone ?? undefined,
              idNumber: input.guest.idNumber ?? undefined,
              nationality: input.guest.nationality ?? undefined,
              notes: input.guest.notes ?? undefined,
            },
          });
          guestId = g.id;
        }
      } else {
        const g = await tx.guest.create({
          data: {
            firstName: input.guest.firstName,
            lastName: input.guest.lastName,
            email: input.guest.email ?? undefined,
            phone: input.guest.phone ?? undefined,
            idNumber: input.guest.idNumber ?? undefined,
            nationality: input.guest.nationality ?? undefined,
            notes: input.guest.notes ?? undefined,
          },
        });
        guestId = g.id;
      }

      // 2) Inventory checks per type (includes unassigned allocations)
      for (const [roomTypeId, qty] of Object.entries(roomTypeCounts)) {
        await ensureRoomTypeHasInventory(tx, { roomTypeId, startDate: checkIn, endDate: checkOut, quantity: qty });
      }

      // 3) Booking
      const bookingNumber = await generateBookingNumber(tx);

      const booking = await tx.booking.create({
        data: {
          bookingNumber,
          status: BookingStatus.CONFIRMED, // back-office default
          source: input.source ?? BookingSource.WALK_IN,
          checkIn,
          checkOut,
          adults,
          children,
          guestId,
          ratePlanId: input.ratePlanId ?? undefined,
          cancellationPolicyId: input.cancellationPolicyId ?? undefined,
          discountType: input.discountType ?? undefined,
          discountValue: input.discountValue ?? undefined,
          internalNotes: input.internalNotes ?? undefined,
          guestNotes: input.guestNotes ?? undefined,
          createdByUserEmail: user?.email ?? undefined,
        },
      });

      // 4) Booking rooms (assigned / unassigned)
      const bookingRooms = [];
      for (const sel of rooms) {
        const perRoomAdults = clamp(sel.adults ?? adults, 1, 20);
        const perRoomChildren = clamp(sel.children ?? children, 0, 20);

        if (sel.roomId) {
          const room = await ensureRoomIsHotelRoom(tx, sel.roomId);

          if (room.roomTypeId && room.roomTypeId !== sel.roomTypeId) {
            throw new HotelError("VALIDATION_ERROR", "Selected room does not match room type", {
              roomId: sel.roomId,
              roomTypeId: sel.roomTypeId,
              roomRoomTypeId: room.roomTypeId,
            });
          }

          await ensureNoDoubleBooking(tx, { roomId: sel.roomId, startDate: checkIn, endDate: checkOut });
        }

        const br = await tx.bookingRoom.create({
          data: {
            bookingId: booking.id,
            roomId: sel.roomId ?? undefined,
            roomTypeId: sel.roomTypeId,
            startDate: checkIn,
            endDate: checkOut,
            adults: perRoomAdults,
            children: perRoomChildren,
            accessibilityRequired: sel.accessibilityRequired ?? false,
            requestedAccessibilityTags: sel.requestedAccessibilityTags ?? [],
            assignedAt: sel.roomId ? new Date() : undefined,
            assignedByUserEmail: sel.roomId ? user?.email ?? undefined : undefined,
          },
        });

        bookingRooms.push(br);
      }

      // 5) Folio + nightly pricing lines
      const folio = await getOrCreateFolio(tx, booking.id);

      // Remove any stray lines (should be none for new booking)
      await tx.folioLine.deleteMany({ where: { folioId: folio.id } });

      let totalNightsSubtotal = 0;

      for (const br of bookingRooms) {
        const quote = await quoteStay({
          prisma: tx,
          roomTypeId: br.roomTypeId,
          checkIn: br.startDate,
          checkOut: br.endDate,
          ratePlanId: booking.ratePlanId,
        });

        totalNightsSubtotal += quote.totals.nightsSubtotal;

        for (const n of quote.nights) {
          const night = await tx.bookingNight.create({
            data: {
              bookingRoomId: br.id,
              date: n.date,
              baseRate: n.baseRate,
              rateAfterRules: n.rateAfterRules,
              finalRate: n.finalRate,
              taxAmount: n.taxAmount,
              feeAmount: n.feeAmount,
            },
          });

          await tx.folioLine.create({
            data: {
              folioId: folio.id,
              type: ChargeType.ROOM_NIGHT,
              description: `Room night (${toISODate(n.date)})`,
              quantity: 1,
              unitPrice: n.finalRate,
              amount: n.finalRate,
              serviceDate: n.date,
              bookingNightId: night.id,
              createdByUserEmail: user?.email ?? undefined,
            },
          });

          if (n.taxAmount > 0) {
            await tx.folioLine.create({
              data: {
                folioId: folio.id,
                type: ChargeType.TAX,
                description: `Tax (${toISODate(n.date)})`,
                quantity: 1,
                unitPrice: n.taxAmount,
                amount: n.taxAmount,
                serviceDate: n.date,
                bookingNightId: night.id,
                createdByUserEmail: user?.email ?? undefined,
              },
            });
          }

          if (n.feeAmount > 0) {
            await tx.folioLine.create({
              data: {
                folioId: folio.id,
                type: ChargeType.FEE,
                description: `Fee (${toISODate(n.date)})`,
                quantity: 1,
                unitPrice: n.feeAmount,
                amount: n.feeAmount,
                serviceDate: n.date,
                bookingNightId: night.id,
                createdByUserEmail: user?.email ?? undefined,
              },
            });
          }
        }

        const perNightFeeSum = quote.nights.reduce((a, x) => a + x.feeAmount, 0);
        const perStayFee = Math.round((quote.totals.feesTotal - perNightFeeSum) * 100) / 100;
        if (perStayFee > 0) {
          await tx.folioLine.create({
            data: {
              folioId: folio.id,
              type: ChargeType.FEE,
              description: `Fee (per stay)`,
              quantity: 1,
              unitPrice: perStayFee,
              amount: perStayFee,
              serviceDate: checkIn,
              createdByUserEmail: user?.email ?? undefined,
            },
          });
        }
      }

      // 6) Discount (booking-level)
      if (booking.discountType && booking.discountValue) {
        let discountAmount = 0;
        if (booking.discountType === DiscountType.PERCENT) discountAmount = totalNightsSubtotal * (booking.discountValue / 100);
        else discountAmount = booking.discountValue;

        discountAmount = Math.round(discountAmount * 100) / 100;
        if (discountAmount > 0) {
          await tx.folioLine.create({
            data: {
              folioId: folio.id,
              type: ChargeType.DISCOUNT,
              description: `Discount`,
              quantity: 1,
              unitPrice: -discountAmount,
              amount: -discountAmount,
              serviceDate: checkIn,
              createdByUserEmail: user?.email ?? undefined,
            },
          });
        }
      }

      // 7) Extras (optional)
      if (input.extras?.length) {
        for (const ex of input.extras) {
          const qty = clamp(ex.quantity, 1, 100);
          const unit = Math.round(ex.unitPrice * 100) / 100;
          const amt = Math.round(unit * qty * 100) / 100;
          await tx.folioLine.create({
            data: {
              folioId: folio.id,
              type: ChargeType.EXTRA,
              description: ex.description,
              quantity: qty,
              unitPrice: unit,
              amount: amt,
              serviceDate: ex.serviceDate ? startOfDayUTC(ex.serviceDate) : checkIn,
              createdByUserEmail: user?.email ?? undefined,
            },
          });
        }
      }

      return tx.booking.findUnique({
        where: { id: booking.id },
        include: {
          guest: true,
          rooms: { include: { room: true, roomType: true, nights: true } },
          folio: { include: { lines: true, payments: true, invoices: true } },
        },
      });
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    }
  );
}

export async function repriceBooking(params: { prisma: PrismaClient; user: AuthUser | null; bookingId: string }) {
  const { prisma, bookingId, user } = params;
  await assertPermission(prisma, user, Permission.HOTEL_PRICING);

  return prisma.$transaction(
    async (tx) => {
      return repriceBookingTx(tx, { user, bookingId });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
  );
}

export async function getBooking(params: { prisma: DBClient; user: AuthUser | null; bookingId: string }) {
  const { prisma, user, bookingId } = params;
  await assertPermission(prisma, user, Permission.HOTEL_VIEW);

  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: {
      guest: true,
      rooms: { include: { room: true, roomType: true, nights: { orderBy: { date: "asc" } } } },
      folio: { include: { lines: true, payments: true, invoices: true } },
      messages: { orderBy: { createdAt: "desc" } },
      tasks: { orderBy: { createdAt: "desc" }, include: { comments: true } },
      roomMoves: { orderBy: { movedAt: "desc" }, include: { fromRoom: true, toRoom: true } },
    },
  });

  if (!booking) throw new HotelError("NOT_FOUND", "Booking not found", { bookingId });
  return booking;
}

export async function updateBooking(params: {
  prisma: PrismaClient;
  user: AuthUser | null;
  bookingId: string;
  patch: Partial<{
    checkIn: Date;
    checkOut: Date;
    adults: number;
    children: number;
    internalNotes: string | null;
    guestNotes: string | null;
    ratePlanId: string | null;
    cancellationPolicyId: string | null;
    discountType: DiscountType | null;
    discountValue: number | null;
  }>;
}) {
  const { prisma, user, bookingId, patch } = params;

  await assertPermission(prisma, user, Permission.HOTEL_EDIT);

  return prisma.$transaction(
    async (tx) => {
      const booking = await tx.booking.findUnique({ where: { id: bookingId }, include: { rooms: true } });
      if (!booking) throw new HotelError("NOT_FOUND", "Booking not found", { bookingId });

      if ([BookingStatus.CANCELLED, BookingStatus.NO_SHOW, BookingStatus.CHECKED_OUT].includes(booking.status)) {
        throw new HotelError("BAD_STATE", `Cannot modify a ${booking.status} booking`);
      }

      const nextCheckIn = patch.checkIn ? startOfDayUTC(patch.checkIn) : startOfDayUTC(booking.checkIn);
      const nextCheckOut = patch.checkOut ? startOfDayUTC(patch.checkOut) : startOfDayUTC(booking.checkOut);

      if (!(nextCheckIn < nextCheckOut)) {
        throw new HotelError("VALIDATION_ERROR", "checkIn must be before checkOut");
      }

      const nextAdults = patch.adults != null ? clamp(patch.adults, 1, 20) : booking.adults;
      const nextChildren = patch.children != null ? clamp(patch.children, 0, 20) : booking.children;

      // Date changes are only allowed pre check-in (or can be extended to manager override)
      if (booking.status === BookingStatus.CHECKED_IN && (patch.checkIn || patch.checkOut)) {
        throw new HotelError("BAD_STATE", "Cannot change dates after check-in (use room move/split)");
      }

      // If any rooms are assigned, ensure availability for new date range
      for (const br of booking.rooms) {
        if (br.roomId) {
          await ensureNoDoubleBooking(tx, { roomId: br.roomId, startDate: nextCheckIn, endDate: nextCheckOut, ignoreBookingId: booking.id });
        }
      }

      const updated = await tx.booking.update({
        where: { id: booking.id },
        data: {
          checkIn: nextCheckIn,
          checkOut: nextCheckOut,
          adults: nextAdults,
          children: nextChildren,
          internalNotes: patch.internalNotes ?? undefined,
          guestNotes: patch.guestNotes ?? undefined,
          ratePlanId: patch.ratePlanId ?? undefined,
          cancellationPolicyId: patch.cancellationPolicyId ?? undefined,
          discountType: patch.discountType ?? undefined,
          discountValue: patch.discountValue ?? undefined,
        },
      });

      await tx.bookingRoom.updateMany({
        where: { bookingId: booking.id },
        data: {
          startDate: nextCheckIn,
          endDate: nextCheckOut,
          adults: nextAdults,
          children: nextChildren,
        },
      });

      // Reprice on date/plan/discount changes (pre check-in)
      if (patch.checkIn || patch.checkOut || patch.ratePlanId !== undefined || patch.discountType !== undefined || patch.discountValue !== undefined) {
        await assertPermission(tx, user, Permission.HOTEL_PRICING);
        await repriceBookingTx(tx, { user, bookingId: booking.id });
      }

      return getBooking({ prisma: tx, user, bookingId: updated.id });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
  );
}

type PenaltyRule = { hoursBefore: number; type: "PERCENT_STAY" | "PERCENT_FIRST_NIGHT" | "FIXED"; value: number };
type PolicyRules = { tiers: PenaltyRule[]; noShow?: PenaltyRule };

function pickTier(tiers: PenaltyRule[], hoursUntil: number): PenaltyRule | null {
  const sorted = [...tiers].sort((a, b) => b.hoursBefore - a.hoursBefore);
  for (const t of sorted) {
    if (hoursUntil >= t.hoursBefore) return t;
  }
  return sorted.length ? sorted[sorted.length - 1] : null;
}

async function computeStayTotalsForPenalty(tx: Prisma.TransactionClient, bookingId: string) {
  const nights = await tx.bookingNight.findMany({
    where: { bookingRoom: { bookingId } },
    select: { finalRate: true, taxAmount: true, feeAmount: true },
  });

  const nightsSubtotal = nights.reduce((a, n) => a + n.finalRate, 0);
  const taxes = nights.reduce((a, n) => a + n.taxAmount, 0);
  const fees = nights.reduce((a, n) => a + n.feeAmount, 0);

  const firstNight = await tx.bookingNight.findFirst({
    where: { bookingRoom: { bookingId } },
    orderBy: { date: "asc" },
    select: { finalRate: true, taxAmount: true, feeAmount: true },
  });

  return {
    nightsSubtotal,
    taxes,
    fees,
    stayTotal: nightsSubtotal + taxes + fees,
    firstNightTotal: firstNight ? firstNight.finalRate + firstNight.taxAmount + firstNight.feeAmount : 0,
  };
}

async function applyCancellationOrNoShow(params: {
  tx: Prisma.TransactionClient;
  bookingId: string;
  kind: "CANCEL" | "NO_SHOW";
  reason?: string | null;
  user: AuthUser | null;
}) {
  const { tx, bookingId, kind, reason, user } = params;

  const booking = await tx.booking.findUnique({
    where: { id: bookingId },
    include: { cancellationPolicy: true, folio: true },
  });
  if (!booking) throw new HotelError("NOT_FOUND", "Booking not found", { bookingId });

  if ([BookingStatus.CHECKED_OUT, BookingStatus.CANCELLED, BookingStatus.NO_SHOW].includes(booking.status)) {
    throw new HotelError("BAD_STATE", `Booking is already ${booking.status}`);
  }

  const policy = booking.cancellationPolicy;
  if (!policy) throw new HotelError("VALIDATION_ERROR", "No cancellation policy attached to booking");

  const rules = policy.rules as PolicyRules;
  const now = new Date();

  const checkIn = startOfDayUTC(booking.checkIn);
  const hoursUntilCheckIn = Math.floor((checkIn.getTime() - now.getTime()) / (1000 * 60 * 60));

  const tier = kind === "NO_SHOW" ? rules.noShow ?? null : pickTier(rules.tiers ?? [], hoursUntilCheckIn);
  if (!tier) throw new HotelError("VALIDATION_ERROR", "Cancellation policy has no tiers");

  const totals = await computeStayTotalsForPenalty(tx, booking.id);

  let penalty = 0;
  let desc = "";

  if (tier.type === "PERCENT_STAY") {
    penalty = totals.stayTotal * (tier.value / 100);
    desc = `${kind === "NO_SHOW" ? "No-show" : "Cancellation"} penalty (${tier.value}% of stay)`;
  } else if (tier.type === "PERCENT_FIRST_NIGHT") {
    penalty = totals.firstNightTotal * (tier.value / 100);
    desc = `${kind === "NO_SHOW" ? "No-show" : "Cancellation"} penalty (${tier.value}% of first night)`;
  } else {
    penalty = tier.value;
    desc = `${kind === "NO_SHOW" ? "No-show" : "Cancellation"} penalty (fixed)`;
  }

  penalty = Math.round(penalty * 100) / 100;

  // Remove computed stay lines + nights; keep manual charges & payments
  const folio = await getOrCreateFolio(tx, booking.id);

  await tx.folioLine.deleteMany({
    where: {
      folioId: folio.id,
      OR: [
        { type: { in: [ChargeType.ROOM_NIGHT, ChargeType.TAX, ChargeType.FEE, ChargeType.DISCOUNT] } },
        { bookingNightId: { not: null } },
      ],
    },
  });
  await tx.bookingNight.deleteMany({ where: { bookingRoom: { bookingId: booking.id } } });

  if (penalty > 0) {
    await tx.folioLine.create({
      data: {
        folioId: folio.id,
        type: ChargeType.CANCELLATION_PENALTY,
        description: reason ? `${desc} — ${reason}` : desc,
        quantity: 1,
        unitPrice: penalty,
        amount: penalty,
        serviceDate: new Date(),
        createdByUserEmail: user?.email ?? undefined,
      },
    });
  }

  await tx.booking.update({
    where: { id: booking.id },
    data: { status: kind === "NO_SHOW" ? BookingStatus.NO_SHOW : BookingStatus.CANCELLED },
  });

  // Release room "currentBooking" if it was somehow set
  await tx.table.updateMany({
    where: { currentBookingId: booking.id },
    data: { currentBookingId: null },
  });

  return booking.id;
}

export async function cancelBooking(params: { prisma: PrismaClient; user: AuthUser | null; bookingId: string; reason?: string | null }) {
  const { prisma, user, bookingId, reason } = params;
  await assertPermission(prisma, user, Permission.HOTEL_CANCEL);

  return prisma.$transaction(
    async (tx) => {
      const id = await applyCancellationOrNoShow({ tx, bookingId, kind: "CANCEL", reason, user });
      return getBooking({ prisma: tx, user, bookingId: id });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
  );
}

export async function markNoShow(params: { prisma: PrismaClient; user: AuthUser | null; bookingId: string; reason?: string | null }) {
  const { prisma, user, bookingId, reason } = params;
  await assertPermission(prisma, user, Permission.HOTEL_CANCEL);

  return prisma.$transaction(
    async (tx) => {
      const id = await applyCancellationOrNoShow({ tx, bookingId, kind: "NO_SHOW", reason, user });
      return getBooking({ prisma: tx, user, bookingId: id });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
  );
}

export async function assignRoom(params: { prisma: PrismaClient; user: AuthUser | null; bookingRoomId: string; roomId?: string | null }) {
  const { prisma, user, bookingRoomId, roomId } = params;
  await assertPermission(prisma, user, Permission.HOTEL_EDIT);

  return prisma.$transaction(
    async (tx) => {
      const bookingId = await assignRoomTx(tx, { user, bookingRoomId, roomId });
      return getBooking({ prisma: tx, user, bookingId });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
  );
}

/**
 * Room move during stay (documented reason).
 * - Splits the BookingRoom segment from "today" to the end.
 * - Preserves existing nightly prices by moving future BookingNight rows to the new segment.
 */
export async function moveRoom(params: { prisma: PrismaClient; user: AuthUser | null; bookingRoomId: string; toRoomId: string; reason: string }) {
  const { prisma, user, bookingRoomId, toRoomId, reason } = params;
  await assertPermission(prisma, user, Permission.HOTEL_EDIT);

  return prisma.$transaction(
    async (tx) => {
      const br = await tx.bookingRoom.findUnique({
        where: { id: bookingRoomId },
        include: { booking: true, room: true },
      });
      if (!br) throw new HotelError("NOT_FOUND", "BookingRoom not found", { bookingRoomId });

      if (br.booking.status !== BookingStatus.CHECKED_IN) {
        throw new HotelError("BAD_STATE", "Room moves are only allowed during an active stay (CHECKED_IN)");
      }

      const today = startOfDayUTC(new Date());
      const segStart = startOfDayUTC(br.startDate);
      const segEnd = startOfDayUTC(br.endDate);

      if (!(today > segStart && today < segEnd)) {
        throw new HotelError("VALIDATION_ERROR", "Room move must happen during the stay", { today: toISODate(today) });
      }

      await ensureRoomIsHotelRoom(tx, toRoomId);

      // Prevent double booking on the target room for the remaining range
      await ensureNoDoubleBooking(tx, { roomId: toRoomId, startDate: today, endDate: segEnd, ignoreBookingId: br.bookingId });

      // Create new segment
      const newSeg = await tx.bookingRoom.create({
        data: {
          bookingId: br.bookingId,
          lineId: br.lineId,
          roomId: toRoomId,
          roomTypeId: br.roomTypeId,
          startDate: today,
          endDate: segEnd,
          adults: br.adults,
          children: br.children,
          assignedAt: new Date(),
          assignedByUserEmail: user?.email ?? undefined,
        },
      });

      // Shorten old segment to "today"
      await tx.bookingRoom.update({
        where: { id: br.id },
        data: { endDate: today },
      });

      // Move future nights from old segment to new segment (preserves prices)
      await tx.bookingNight.updateMany({
        where: { bookingRoomId: br.id, date: { gte: today } },
        data: { bookingRoomId: newSeg.id },
      });

      // Log
      await tx.roomMove.create({
        data: {
          bookingId: br.bookingId,
          fromRoomId: br.roomId ?? undefined,
          toRoomId,
          reason,
          movedByUserEmail: user?.email ?? undefined,
        },
      });

      // Room status changes
      if (br.roomId) {
        await tx.table.update({
          where: { id: br.roomId },
          data: { roomStatus: RoomStatus.VACANT_DIRTY, needsCleaning: true, currentBookingId: null },
        });

        await tx.employeeTask.create({
          data: {
            title: `Clean room`,
            type: TaskType.HOUSEKEEPING,
            priority: TaskPriority.NORMAL,
            status: TaskStatus.OPEN,
            roomId: br.roomId,
            bookingId: br.bookingId,
            description: `Auto-generated after room move. Reason: ${reason}`,
            createdByUserEmail: user?.email ?? undefined,
          },
        });
      }

      await tx.table.update({
        where: { id: toRoomId },
        data: { roomStatus: RoomStatus.OCCUPIED, currentBookingId: br.bookingId },
      });

      return getBooking({ prisma: tx, user, bookingId: br.bookingId });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
  );
}

/**
 * Check-in workflow: marks booking CHECKED_IN and rooms OCCUPIED.
 */
export async function checkIn(params: {
  prisma: PrismaClient;
  user: AuthUser | null;
  bookingId: string;
  idVerified: boolean;
  termsAccepted: boolean;
  depositAmount?: number | null;
}) {
  const { prisma, user, bookingId } = params;
  await assertPermission(prisma, user, Permission.HOTEL_EDIT);

  return prisma.$transaction(
    async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
        include: { rooms: true },
      });
      if (!booking) throw new HotelError("NOT_FOUND", "Booking not found", { bookingId });

      if (![BookingStatus.CONFIRMED, BookingStatus.PENDING].includes(booking.status)) {
        throw new HotelError("BAD_STATE", `Cannot check-in booking in status ${booking.status}`);
      }

      // Ensure all bookingRooms have a physical room assigned (auto-allocate if missing)
      for (const br of booking.rooms) {
        if (!br.roomId) {
          await assignRoomTx(tx, { user, bookingRoomId: br.id, roomId: null });
        }
      }

      // Validate rooms are ready (not out of order; dirty requires permission)
      const assigned = await tx.bookingRoom.findMany({ where: { bookingId: booking.id }, select: { roomId: true } });
      const roomIds = assigned.map((r) => r.roomId).filter(Boolean) as string[];

      const rooms = await tx.table.findMany({ where: { id: { in: roomIds } } });
      for (const r of rooms) {
        if ([RoomStatus.OUT_OF_ORDER, RoomStatus.MAINTENANCE].includes(r.roomStatus)) {
          throw new HotelError("BAD_STATE", "Room is not available for check-in", { roomId: r.id, roomStatus: r.roomStatus });
        }
        if (r.roomStatus === RoomStatus.VACANT_DIRTY) {
          await assertPermission(tx, user, Permission.HOUSEKEEPING_UPDATE);
        }
      }

      await tx.booking.update({
        where: { id: booking.id },
        data: {
          status: BookingStatus.CHECKED_IN,
          checkedInAt: new Date(),
          idVerified: params.idVerified,
          termsAccepted: params.termsAccepted,
          depositRequired: params.depositAmount != null,
          depositAmount: params.depositAmount ?? undefined,
        },
      });

      await tx.table.updateMany({
        where: { id: { in: roomIds } },
        data: { roomStatus: RoomStatus.OCCUPIED, currentBookingId: booking.id, needsCleaning: false },
      });

      return getBooking({ prisma: tx, user, bookingId: booking.id });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
  );
}

/**
 * Check-out workflow:
 * - adds optional minibar/damage
 * - validates folio balance (unless manager override)
 * - issues invoice
 * - sets rooms to VACANT_DIRTY + creates housekeeping tasks
 */
export async function checkOut(params: {
  prisma: PrismaClient;
  user: AuthUser | null;
  bookingId: string;
  allowOpenBalance?: boolean; // manager override
  damageReport?: string | null;
  minibarCharge?: number | null;
}) {
  const { prisma, user, bookingId } = params;
  await assertPermission(prisma, user, Permission.HOTEL_EDIT);

  return prisma.$transaction(
    async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
        include: { rooms: true },
      });
      if (!booking) throw new HotelError("NOT_FOUND", "Booking not found", { bookingId });

      if (booking.status !== BookingStatus.CHECKED_IN) {
        throw new HotelError("BAD_STATE", `Cannot check-out booking in status ${booking.status}`);
      }

      const folio = await getOrCreateFolio(tx, booking.id);

      // Optional minibar/damage charges (added before final balance check + invoice)
      if (params.minibarCharge && params.minibarCharge > 0) {
        await tx.folioLine.create({
          data: {
            folioId: folio.id,
            type: ChargeType.EXTRA,
            description: "Minibar",
            quantity: 1,
            unitPrice: params.minibarCharge,
            amount: params.minibarCharge,
            serviceDate: new Date(),
            createdByUserEmail: user?.email ?? undefined,
          },
        });
      }

      if (params.damageReport) {
        await tx.folioLine.create({
          data: {
            folioId: folio.id,
            type: ChargeType.DAMAGE,
            description: `Damage report: ${params.damageReport}`,
            quantity: 1,
            unitPrice: 0,
            amount: 0,
            serviceDate: new Date(),
            createdByUserEmail: user?.email ?? undefined,
          },
        });
      }

      const folioSummary = await getFolioSummary(tx, booking.id);
      if (folioSummary.totals.balanceDue !== 0 && !params.allowOpenBalance) {
        await assertPermission(tx, user, Permission.HOTEL_REFUNDS);
      }

      // Issue invoice after all charges are in
      const invoice = await issueInvoice(tx, booking.id);

      await tx.booking.update({
        where: { id: booking.id },
        data: { status: BookingStatus.CHECKED_OUT, checkedOutAt: new Date() },
      });

      const roomIds = booking.rooms.map((r) => r.roomId).filter(Boolean) as string[];
      await tx.table.updateMany({
        where: { id: { in: roomIds } },
        data: { roomStatus: RoomStatus.VACANT_DIRTY, needsCleaning: true, currentBookingId: null },
      });

      for (const roomId of roomIds) {
        await tx.employeeTask.create({
          data: {
            title: `Clean room`,
            type: TaskType.HOUSEKEEPING,
            priority: TaskPriority.NORMAL,
            status: TaskStatus.OPEN,
            roomId,
            bookingId: booking.id,
            description: `Auto-generated after check-out.`,
            createdByUserEmail: user?.email ?? undefined,
          },
        });
      }

      const bookingFull = await getBooking({ prisma: tx, user, bookingId: booking.id });
      return { booking: bookingFull, invoice };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
  );
}

/**
 * Room board query: returns rooms + booking blocks in a date range.
 * Used by the UI grid (rows=rooms, columns=days).
 */
export async function getRoomBoard(params: {
  prisma: PrismaClient;
  user: AuthUser | null;
  rangeStart: Date;
  rangeEnd: Date;
  areaId?: string | null;
  roomTypeId?: string | null;
  roomStatus?: RoomStatus | null;
}) {
  const { prisma, user } = params;
  await assertPermission(prisma, user, Permission.HOTEL_VIEW);

  const rangeStart = startOfDayUTC(params.rangeStart);
  const rangeEnd = startOfDayUTC(params.rangeEnd);

  const rooms = await prisma.table.findMany({
    where: {
      kind: UnitKind.ROOM,
      ...(params.areaId ? { areaId: params.areaId } : {}),
      ...(params.roomTypeId ? { roomTypeId: params.roomTypeId } : {}),
      ...(params.roomStatus ? { roomStatus: params.roomStatus } : {}),
    },
    include: { area: true, roomType: true },
    orderBy: [{ areaId: "asc" }, { tableNumber: "asc" }],
  });

  const bookings = await prisma.bookingRoom.findMany({
    where: {
      startDate: { lt: rangeEnd },
      endDate: { gt: rangeStart },
      roomId: { in: rooms.map((r) => r.id) },
      booking: { status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN] } },
    },
    include: { booking: { include: { guest: true } } },
  });

  const blocksByRoom = bookings.reduce<Record<string, any[]>>((acc, br) => {
    const roomId = br.roomId!;
    acc[roomId] = acc[roomId] ?? [];
    acc[roomId].push({
      bookingRoomId: br.id,
      bookingId: br.bookingId,
      startDate: br.startDate,
      endDate: br.endDate,
      status: br.booking.status,
      guestName: `${br.booking.guest.firstName} ${br.booking.guest.lastName}`,
      bookingNumber: br.booking.bookingNumber,
    });
    return acc;
  }, {});

  return {
    rangeStart,
    rangeEnd,
    rooms: rooms.map((r) => ({
      id: r.id,
      roomNumber: r.tableNumber,
      areaId: r.areaId,
      areaName: r.area?.name ?? "",
      roomTypeName: r.roomType?.name ?? "",
      roomTypeId: r.roomTypeId,
      roomStatus: r.roomStatus,
      needsCleaning: r.needsCleaning,
      lastCleanedAt: r.lastCleanedAt,
      accessibilityTags: r.accessibilityTags,
      blocks: (blocksByRoom[r.id] ?? []).sort((a, b) => a.startDate.getTime() - b.startDate.getTime()),
    })),
  };
}

/**
 * Arrivals/Departures/In-house lists for reception dashboard.
 */
export async function getDailyOps(params: { prisma: PrismaClient; user: AuthUser | null; date: Date }) {
  const { prisma, user } = params;
  await assertPermission(prisma, user, Permission.HOTEL_VIEW);

  const day = startOfDayUTC(params.date);
  const next = new Date(day.getTime() + 24 * 3600 * 1000);

  const [arrivals, departures, inHouse] = await Promise.all([
    prisma.booking.findMany({
      where: {
        checkIn: { gte: day, lt: next },
        status: { in: [BookingStatus.CONFIRMED, BookingStatus.PENDING] },
      },
      include: { guest: true, rooms: { include: { room: true, roomType: true } } },
      orderBy: { checkIn: "asc" },
    }),
    prisma.booking.findMany({
      where: {
        checkOut: { gte: day, lt: next },
        status: { in: [BookingStatus.CHECKED_IN] },
      },
      include: { guest: true, rooms: { include: { room: true, roomType: true } } },
      orderBy: { checkOut: "asc" },
    }),
    prisma.booking.findMany({
      where: { status: BookingStatus.CHECKED_IN },
      include: { guest: true, rooms: { include: { room: true, roomType: true } } },
      orderBy: { checkIn: "asc" },
    }),
  ]);

  return { date: day, arrivals, departures, inHouse };
}
