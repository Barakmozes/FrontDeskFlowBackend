import { BookingStatus, UnitKind } from "@prisma/client";
import type { DBClient } from "./db";
import { eachNightUTC, rangesOverlap, startOfDayUTC } from "./dates";
import { HotelError } from "./errors";
import { quoteStay } from "./pricing";

export type AvailabilityFilters = {
  checkIn: Date;
  checkOut: Date;
  adults: number;
  children: number;

  roomTypeId?: string | null;

  amenityIds?: string[] | null;
  accessibilityTags?: string[] | null;

  // price filters apply to TOTAL stay estimate (after rules/taxes/fees)
  minTotal?: number | null;
  maxTotal?: number | null;

  areaId?: string | null; // floor / area
};

export type AvailableRoom = {
  id: string;
  roomNumber: number;
  areaId: string;
  areaName: string;
  roomTypeId: string | null;
  roomTypeName: string | null;
  roomStatus: string;
};

export type AvailableRoomType = {
  id: string;
  code: string;
  name: string;
  availableCount: number;
  quoteTotal: number;
  nightsSubtotal: number;
  taxesTotal: number;
  feesTotal: number;
};

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

export async function searchAvailability(prisma: DBClient, filters: AvailabilityFilters) {
  const checkIn = startOfDayUTC(filters.checkIn);
  const checkOut = startOfDayUTC(filters.checkOut);

  if (!(checkIn < checkOut)) {
    throw new HotelError("VALIDATION_ERROR", "checkIn must be before checkOut");
  }

  const adults = clamp(filters.adults ?? 1, 1, 20);
  const children = clamp(filters.children ?? 0, 0, 20);

  // 1) Load candidate rooms (specific inventory)
  const rooms = await prisma.table.findMany({
    where: {
      kind: UnitKind.ROOM,
      ...(filters.areaId ? { areaId: filters.areaId } : {}),
      ...(filters.roomTypeId ? { roomTypeId: filters.roomTypeId } : {}),
      // roomStatus filter is NOT part of availability; a dirty room can still be booked for future.
    },
    include: { area: true, roomType: { include: { amenities: true } } },
  });

  // 2) Load conflicts for assigned rooms (same roomId overlap)
  const conflicts = await prisma.bookingRoom.findMany({
    where: {
      roomId: { in: rooms.map((r) => r.id) },
      startDate: { lt: checkOut },
      endDate: { gt: checkIn },
      booking: { status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN] } },
    },
    select: { roomId: true },
  });

  const conflictedRoomIds = new Set(conflicts.map((c) => c.roomId).filter(Boolean) as string[]);

  const availableRooms: AvailableRoom[] = rooms
    .filter((r) => !conflictedRoomIds.has(r.id))
    .filter((r) => {
      // capacity filters (on RoomType)
      const rt = r.roomType;
      if (!rt) return true; // rooms without type are allowed but not ideal
      return rt.capacityAdults >= adults && rt.capacityChildren >= children;
    })
    .filter((r) => {
      // amenity filters are applied via RoomType amenities
      if (!filters.amenityIds?.length) return true;
      const rtAmenityIds = r.roomType?.amenities.map((a) => a.amenityId) ?? [];
      return filters.amenityIds.every((id) => rtAmenityIds.includes(id));
    })
    .filter((r) => {
      // accessibility tags filter (RoomType + Room-level tags)
      if (!filters.accessibilityTags?.length) return true;
      const roomTags = r.accessibilityTags ?? [];
      const typeTags = r.roomType?.accessibilityTags ?? [];
      const combined = new Set([...roomTags, ...typeTags]);
      return filters.accessibilityTags.every((t) => combined.has(t));
    })
    .map((r) => ({
      id: r.id,
      roomNumber: r.tableNumber,
      areaId: r.areaId,
      areaName: r.area?.name ?? "",
      roomTypeId: r.roomTypeId,
      roomTypeName: r.roomType?.name ?? null,
      roomStatus: r.roomStatus,
    }));

  // 3) Room type summaries (real-time by inventory)
  const roomTypes = await prisma.roomType.findMany({
    where: filters.roomTypeId ? { id: filters.roomTypeId } : {},
    include: { amenities: true },
  });

  const nights = eachNightUTC(checkIn, checkOut);

  const summaries: AvailableRoomType[] = [];
  for (const rt of roomTypes) {
    if (rt.capacityAdults < adults || rt.capacityChildren < children) continue;

    // amenity filter for room type
    if (filters.amenityIds?.length) {
      const typeAmenityIds = rt.amenities.map((a) => a.amenityId);
      if (!filters.amenityIds.every((id) => typeAmenityIds.includes(id))) continue;
    }

    // accessibility tag filter for room type
    if (filters.accessibilityTags?.length) {
      if (!filters.accessibilityTags.every((t) => rt.accessibilityTags.includes(t))) continue;
    }

    const totalRooms = await prisma.table.count({
      where: { kind: UnitKind.ROOM, roomTypeId: rt.id, ...(filters.areaId ? { areaId: filters.areaId } : {}) },
    });

    const allocations = await prisma.bookingRoom.findMany({
      where: {
        roomTypeId: rt.id,
        startDate: { lt: checkOut },
        endDate: { gt: checkIn },
        booking: { status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN] } },
      },
      select: { startDate: true, endDate: true },
    });

    const bookedByNight = nights.map((night) => {
      return allocations.reduce((acc, a) => {
        const aStart = startOfDayUTC(a.startDate);
        const aEnd = startOfDayUTC(a.endDate);
        return rangesOverlap(aStart, aEnd, night, new Date(night.getTime() + 24 * 3600 * 1000)) ? acc + 1 : acc;
      }, 0);
    });

    const minAvailable = nights.length
      ? bookedByNight.reduce((min, booked) => Math.min(min, Math.max(0, totalRooms - booked)), Infinity)
      : 0;

    const quote = await quoteStay({
      prisma,
      roomTypeId: rt.id,
      checkIn,
      checkOut,
      ratePlanId: undefined,
    });

    // total filter
    if (filters.minTotal != null && quote.totals.grandTotal < filters.minTotal) continue;
    if (filters.maxTotal != null && quote.totals.grandTotal > filters.maxTotal) continue;

    summaries.push({
      id: rt.id,
      code: rt.code,
      name: rt.name,
      availableCount: Number.isFinite(minAvailable) ? minAvailable : 0,
      quoteTotal: quote.totals.grandTotal,
      nightsSubtotal: quote.totals.nightsSubtotal,
      taxesTotal: quote.totals.taxesTotal,
      feesTotal: quote.totals.feesTotal,
    });
  }

  return {
    availableRooms,
    roomTypeSummaries: summaries.sort((a, b) => b.availableCount - a.availableCount),
  };
}
