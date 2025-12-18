/**
 * Hotel dates: treat check-in/check-out as date-only values.
 * -----------------------------------------------------------
 * Conventions used throughout the PMS module:
 * - checkIn  is inclusive
 * - checkOut is exclusive
 *
 * This prevents off-by-one issues and aligns with "nights = checkOut - checkIn".
 */
export function toISODate(d: Date): string {
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function dateOnlyToUTC(dateStr: string): Date {
  // Supports YYYY-MM-DD
  const [y, m, d] = dateStr.split("-").map((x) => Number(x));
  if (!y || !m || !d) throw new Error(`Invalid date string: ${dateStr}`);
  return new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
}

export function startOfDayUTC(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 0, 0, 0, 0));
}

export function addDaysUTC(date: Date, days: number): Date {
  const d = new Date(date.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return startOfDayUTC(d);
}

export function diffDaysUTC(start: Date, end: Date): number {
  const ms = startOfDayUTC(end).getTime() - startOfDayUTC(start).getTime();
  return Math.max(0, Math.round(ms / (1000 * 60 * 60 * 24)));
}

export function eachNightUTC(checkIn: Date, checkOut: Date): Date[] {
  const nights = diffDaysUTC(checkIn, checkOut);
  const out: Date[] = [];
  for (let i = 0; i < nights; i += 1) {
    out.push(addDaysUTC(checkIn, i));
  }
  return out;
}

export function rangesOverlap(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  // Half-open interval overlap
  return aStart < bEnd && aEnd > bStart;
}
