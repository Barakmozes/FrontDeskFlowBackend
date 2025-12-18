import { BookingStatus, DiscountType, TaxType, FeeFrequency, UnitKind } from "@prisma/client";
import type { DBClient } from "./db";
import { eachNightUTC, rangesOverlap, startOfDayUTC, toISODate } from "./dates";
import { HotelError } from "./errors";

export type QuoteNight = {
  date: Date;
  baseRate: number;
  rateAfterRules: number;
  finalRate: number;
  taxAmount: number;
  feeAmount: number;
  occupancyPct: number;
};

export type QuoteResult = {
  roomTypeId: string;
  ratePlanId: string | null;
  nights: QuoteNight[];
  totals: {
    nightsSubtotal: number;
    taxesTotal: number;
    feesTotal: number;
    discountTotal: number;
    grandTotal: number;
  };
};

type RateRuleConditions = {
  from?: string; // YYYY-MM-DD
  to?: string; // YYYY-MM-DD
  daysOfWeek?: number[]; // 0=Sun..6=Sat (UTC)
  isWeekend?: boolean;
  minOccupancyPct?: number;
  maxOccupancyPct?: number;
};

type RateRuleAdjustment = {
  type: "PERCENT" | "FIXED";
  value: number;
};

function isWithinDateOnly(date: Date, from?: string, to?: string): boolean {
  const iso = toISODate(date);
  if (from && iso < from) return false;
  if (to && iso > to) return false;
  return true;
}

function isWeekendUTC(date: Date): boolean {
  const d = date.getUTCDay(); // 0..6
  return d === 5 || d === 6; // Fri/Sat as weekend example (adjust if needed)
}

function applyAdjustment(amount: number, adj: RateRuleAdjustment): number {
  if (adj.type === "PERCENT") return amount * (1 + adj.value / 100);
  return amount + adj.value;
}

/**
 * Quote nightly prices for a stay.
 * - Reads RoomType.baseRate
 * - Applies RatePlan rules
 * - Computes occupancy-based rules using current inventory + allocations
 * - Applies tax/fee
 * - Applies optional discount (percent/fixed)
 */
export async function quoteStay(params: {
  prisma: DBClient;
  roomTypeId: string;
  checkIn: Date;
  checkOut: Date;
  ratePlanId?: string | null;
  discountType?: DiscountType | null;
  discountValue?: number | null;
}): Promise<QuoteResult> {
  const { prisma, roomTypeId } = params;
  const checkIn = startOfDayUTC(params.checkIn);
  const checkOut = startOfDayUTC(params.checkOut);

  if (!(checkIn < checkOut)) {
    throw new HotelError("VALIDATION_ERROR", "checkIn must be before checkOut");
  }

  const [roomType, ratePlan] = await Promise.all([
    prisma.roomType.findUnique({ where: { id: roomTypeId } }),
    params.ratePlanId ? prisma.ratePlan.findUnique({ where: { id: params.ratePlanId }, include: { rules: true } }) : prisma.ratePlan.findFirst({ where: { isActive: true }, include: { rules: true } }),
  ]);

  if (!roomType) throw new HotelError("NOT_FOUND", "RoomType not found", { roomTypeId });

  const plan = ratePlan ?? null;

  const [tax, fee] = await Promise.all([
    plan?.defaultTaxId ? prisma.tax.findUnique({ where: { id: plan.defaultTaxId } }) : null,
    plan?.defaultFeeId ? prisma.fee.findUnique({ where: { id: plan.defaultFeeId } }) : null,
  ]);

  // Inventory for occupancy calc
  const totalRooms = await prisma.table.count({
    where: { kind: UnitKind.ROOM, roomTypeId },
  });

  // Existing allocations for that roomType overlapping the stay range
  const allocations = await prisma.bookingRoom.findMany({
    where: {
      roomTypeId,
      startDate: { lt: checkOut },
      endDate: { gt: checkIn },
      booking: { status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN] } },
    },
    select: { startDate: true, endDate: true },
  });

  const nights = eachNightUTC(checkIn, checkOut);
  const rules = (plan?.rules ?? [])
    .filter((r) => r.isActive)
    .sort((a, b) => a.priority - b.priority);

  const quoteNights: QuoteNight[] = nights.map((night) => {
    const bookedCount = allocations.reduce((acc, a) => {
      const aStart = startOfDayUTC(a.startDate);
      const aEnd = startOfDayUTC(a.endDate);
      return rangesOverlap(aStart, aEnd, night, new Date(night.getTime() + 24 * 3600 * 1000)) ? acc + 1 : acc;
    }, 0);

    const occupancyPct = totalRooms > 0 ? Math.round((bookedCount / totalRooms) * 1000) / 10 : 0;

    let base = roomType.baseRate;
    let afterRules = base;

    for (const r of rules) {
      const cond = r.conditions as RateRuleConditions;
      const adj = r.adjustment as RateRuleAdjustment;

      if (!isWithinDateOnly(night, cond.from, cond.to)) continue;

      if (cond.daysOfWeek?.length) {
        const day = night.getUTCDay();
        if (!cond.daysOfWeek.includes(day)) continue;
      }

      if (cond.isWeekend !== undefined) {
        if (cond.isWeekend !== isWeekendUTC(night)) continue;
      }

      if (cond.minOccupancyPct !== undefined && occupancyPct < cond.minOccupancyPct) continue;
      if (cond.maxOccupancyPct !== undefined && occupancyPct > cond.maxOccupancyPct) continue;

      afterRules = applyAdjustment(afterRules, adj);
    }

    // Tax
    let taxAmount = 0;
    if (tax && tax.isActive) {
      if (tax.type === TaxType.PERCENT) taxAmount = afterRules * (tax.value / 100);
      else taxAmount = tax.value;
    }

    // Fee
    let feeAmount = 0;
    if (fee && fee.isActive) {
      if (fee.frequency === FeeFrequency.PER_NIGHT) {
        if (fee.type === TaxType.PERCENT) feeAmount = afterRules * (fee.value / 100);
        else feeAmount = fee.value;
      }
    }

    // Round money to 2 decimals
    const round2 = (n: number) => Math.round(n * 100) / 100;

    const finalRate = round2(afterRules);

    return {
      date: night,
      baseRate: round2(base),
      rateAfterRules: finalRate,
      finalRate,
      taxAmount: round2(taxAmount),
      feeAmount: round2(feeAmount),
      occupancyPct,
    };
  });

  const nightsSubtotal = quoteNights.reduce((a, n) => a + n.finalRate, 0);
  const taxesTotal = quoteNights.reduce((a, n) => a + n.taxAmount, 0);

  let feesTotal = quoteNights.reduce((a, n) => a + n.feeAmount, 0);

  // PER_STAY fee applies once
  if (fee && fee.isActive && fee.frequency === FeeFrequency.PER_STAY) {
    feesTotal += fee.type === TaxType.PERCENT ? nightsSubtotal * (fee.value / 100) : fee.value;
  }

  // Discounts apply to room-night subtotal only (can be extended)
  let discountTotal = 0;
  if (params.discountType && params.discountValue) {
    if (params.discountType === DiscountType.PERCENT) discountTotal = nightsSubtotal * (params.discountValue / 100);
    else discountTotal = params.discountValue;
  }

  const grandTotal = nightsSubtotal + taxesTotal + feesTotal - discountTotal;

  const round2 = (n: number) => Math.round(n * 100) / 100;

  return {
    roomTypeId,
    ratePlanId: plan?.id ?? null,
    nights: quoteNights,
    totals: {
      nightsSubtotal: round2(nightsSubtotal),
      taxesTotal: round2(taxesTotal),
      feesTotal: round2(feesTotal),
      discountTotal: round2(discountTotal),
      grandTotal: round2(grandTotal),
    },
  };
}
