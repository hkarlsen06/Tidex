import type { Amount, DaySummary } from "@/features/schedule/model";
import { clock, clockMinutes } from "@/features/shifts/time";
import type { FriendShift } from "./schedule";

// What the shared calendar shows per day (SharedShiftsCalendarView.calendarMetrics).

/** A currency's pay. Amounts in different currencies never add up. */
export type Earnings = { currency: string; net: number; gross: number; hasTax: boolean };

/** After tax when the shift's job has tax on, else gross: the amount iOS shows for a shift. */
export const shownAmount = (shift: FriendShift) => (shift.pay ? (shift.pay.taxEnabled ? shift.pay.net : shift.pay.gross) : 0);

export const groupByDate = <T extends { shiftDate: string }>(shifts: readonly T[]): Map<string, T[]> => {
  const byDate = new Map<string, T[]>();
  for (const shift of shifts) byDate.set(shift.shiftDate, [...(byDate.get(shift.shiftDate) ?? []), shift]);
  return byDate;
};

/** The priced shifts' pay per currency, in the order the currencies first appear. Overlapping shifts count once. */
export function earningsOf(shifts: readonly FriendShift[], currencyOf: (shift: FriendShift) => string): Earnings[] {
  const totals = new Map<string, Earnings>();
  for (const shift of shifts) {
    if (!shift.pay || shift.excluded) continue;
    const currency = currencyOf(shift);
    const total = totals.get(currency) ?? { currency, net: 0, gross: 0, hasTax: false };
    total.net += shownAmount(shift);
    total.gross += shift.pay.gross;
    total.hasTax ||= shift.pay.taxEnabled;
    totals.set(currency, total);
  }
  return [...totals.values()];
}

/** The header's two lines: after tax over before tax, or just the gross when tax is off (CalendarHeaderTotals). */
export function headerAmounts(earnings: readonly Earnings[]): { primary: Amount[] | null; secondary: Amount[] | null } {
  const paid = earnings.filter((e) => e.gross > 0);
  if (paid.length === 0) return { primary: null, secondary: null };
  // `net` is the gross for shifts without tax, so it is the shown amount either way.
  const primary = paid.map((e) => ({ currency: e.currency, amount: e.net }));
  return { primary, secondary: paid.some((e) => e.hasTax) ? paid.map((e) => ({ currency: e.currency, amount: e.gross })) : null };
}

/** The month's total, from the shifts as recorded: a shift near midnight stays in the friend's month whatever clock the grid shows. */
export function monthEarnings(recorded: readonly FriendShift[], year: number, month: number, currencyOf: (shift: FriendShift) => string): Earnings[] {
  const prefix = `${year}-${String(month).padStart(2, "0")}`;
  return earningsOf(recorded.filter((shift) => shift.shiftDate.startsWith(prefix)), currencyOf);
}

/** The selected days' total: days without shifts add nothing. */
export function selectionEarnings(
  byDate: ReadonlyMap<string, readonly FriendShift[]>,
  dates: readonly string[],
  currencyOf: (shift: FriendShift) => string,
): Earnings[] {
  return earningsOf(dates.flatMap((date) => byDate.get(date) ?? []), currencyOf);
}

/** A grid cell's summary for a friend's day (HoursData spanning the shifts, CalendarEarningsData for money). */
export function friendDaySummary(shifts: readonly FriendShift[], currency: (shift: FriendShift) => string): DaySummary {
  let opens: { start: string; minutes: number; jobId: string | null } | null = null;
  let closes: { end: string; minutes: number; jobId: string | null } | null = null;
  const net: { currency: string; amount: number }[] = [];
  const gross: { currency: string; amount: number }[] = [];
  const add = (list: { currency: string; amount: number }[], code: string, amount: number) => {
    const existing = list.find((n) => n.currency === code);
    if (existing) existing.amount += amount;
    else list.push({ currency: code, amount });
  };
  let taxEnabled = false;
  for (const shift of shifts) {
    const start = clock(shift.startTime);
    const end = clock(shift.endTime);
    const startMinutes = clockMinutes(start);
    const endMinutes = clockMinutes(end);
    const spanEnd = endMinutes <= startMinutes ? endMinutes + 1440 : endMinutes;
    if (!opens || startMinutes < opens.minutes) opens = { start, minutes: startMinutes, jobId: shift.jobId };
    if (!closes || spanEnd > closes.minutes) closes = { end, minutes: spanEnd, jobId: shift.jobId };
    if (shift.pay && !shift.excluded) {
      const code = currency(shift);
      add(net, code, shownAmount(shift));
      add(gross, code, shift.pay.gross);
      taxEnabled ||= shift.pay.taxEnabled;
    }
  }
  return {
    shiftCount: shifts.length,
    eventCount: 0,
    opens: opens?.start ?? null,
    closes: closes ? (closes.minutes === 1440 ? "24:00" : closes.end) : null,
    closesNextDay: (closes?.minutes ?? 0) > 1440,
    net,
    gross,
    taxEnabled,
    openJobId: opens?.jobId ?? null,
    closeJobId: closes?.jobId ?? null,
    hasConflict: false,
    // The friend calendar speaks its own label (FriendCalendar.labelOf).
    times: [],
    workplaces: [],
    hasExcluded: shifts.some((shift) => shift.excluded),
    recurringOnly: false,
  };
}

type Clocks = { startTime: string; endTime: string };

const minuteSpan = ({ startTime, endTime }: Clocks) => {
  const start = clockMinutes(startTime);
  const end = clockMinutes(endTime);
  return { start, end: end <= start ? end + 1440 : end };
};

/**
 * The dates where a friend shift and one of the viewer's share time, each dated by when the
 * shared time starts. Shifts on different dates count too, so a night shift meets the next
 * morning's. iOS compares only shifts on the same date and misses that case.
 */
function overlapDates(friendByDate: ReadonlyMap<string, readonly Clocks[]>, ownByDate: ReadonlyMap<string, readonly Clocks[]>): Set<string> {
  const onOneClock = (byDate: ReadonlyMap<string, readonly Clocks[]>) =>
    [...byDate].flatMap(([date, list]) => {
      const midnight = Date.parse(`${date}T00:00:00Z`) / 60_000;
      return list.map((c) => {
        const { start, end } = minuteSpan(c);
        return { start: midnight + start, end: midnight + end };
      });
    });
  const own = onOneClock(ownByDate);
  const dates = new Set<string>();
  for (const x of onOneClock(friendByDate)) {
    for (const y of own) {
      if (x.start < y.end && y.start < x.end) dates.add(new Date(Math.max(x.start, y.start) * 60_000).toISOString().slice(0, 10));
    }
  }
  return dates;
}

/** Who works on a day while superimposing: both with overlapping times, or only one of the two. */
export type DayMarker = "both" | "you" | "friend";

export function dayMarkers(
  friendByDate: ReadonlyMap<string, readonly Clocks[]>,
  ownByDate: ReadonlyMap<string, readonly Clocks[]>,
  canMarkOverlap: boolean,
): Map<string, DayMarker> {
  const both = canMarkOverlap ? overlapDates(friendByDate, ownByDate) : new Set<string>();
  const markers = new Map<string, DayMarker>();
  for (const date of new Set([...friendByDate.keys(), ...ownByDate.keys()])) {
    const friend = friendByDate.get(date) ?? [];
    const own = ownByDate.get(date) ?? [];
    if (both.has(date)) markers.set(date, "both");
    else if (friend.length > 0 && own.length === 0) markers.set(date, "friend");
    else if (own.length > 0 && friend.length === 0) markers.set(date, "you");
  }
  return markers;
}
