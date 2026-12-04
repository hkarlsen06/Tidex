import type { DaySummary } from "@/features/schedule/model";
import { clock, clockMinutes } from "@/features/shifts/time";
import type { FriendShift } from "./schedule";

// What the shared calendar shows per day (SharedShiftsCalendarView.calendarMetrics).

export type Earnings = { net: number; gross: number; hasTax: boolean };

/** After tax when the shift's job has tax on, else gross: the amount iOS shows for a shift. */
export const shownAmount = (shift: FriendShift) => (shift.pay ? (shift.pay.taxEnabled ? shift.pay.net : shift.pay.gross) : 0);

export const groupByDate = <T extends { shiftDate: string }>(shifts: readonly T[]): Map<string, T[]> => {
  const byDate = new Map<string, T[]>();
  for (const shift of shifts) byDate.set(shift.shiftDate, [...(byDate.get(shift.shiftDate) ?? []), shift]);
  return byDate;
};

export function earningsOf(shifts: readonly FriendShift[]): Earnings {
  let net = 0;
  let gross = 0;
  let hasTax = false;
  for (const shift of shifts) {
    net += shownAmount(shift);
    gross += shift.pay?.gross ?? 0;
    hasTax ||= shift.pay?.taxEnabled ?? false;
  }
  return { net, gross, hasTax };
}

/** The header's two amounts: after tax over before tax, or just the gross when tax is off (CalendarHeaderTotals). */
export function headerAmounts(earnings: Earnings): { primary: number | null; secondary: number | null } {
  const shown = earnings.hasTax ? earnings.net : earnings.gross;
  return { primary: earnings.gross > 0 ? shown : null, secondary: earnings.hasTax && earnings.gross > 0 ? earnings.gross : null };
}

/** The month's total, from the shifts as recorded: a shift near midnight stays in the friend's month whatever clock the grid shows. */
export function monthEarnings(recorded: readonly FriendShift[], year: number, month: number): Earnings {
  const prefix = `${year}-${String(month).padStart(2, "0")}`;
  return earningsOf(recorded.filter((shift) => shift.shiftDate.startsWith(prefix)));
}

/** The selected days' total: days without shifts add nothing. */
export function selectionEarnings(byDate: ReadonlyMap<string, readonly FriendShift[]>, dates: readonly string[]): Earnings {
  return earningsOf(dates.flatMap((date) => byDate.get(date) ?? []));
}

/** A grid cell's summary for a friend's day (HoursData spanning the shifts, CalendarEarningsData for money). */
export function friendDaySummary(shifts: readonly FriendShift[], currency: (shift: FriendShift) => string): DaySummary {
  let opens: { start: string; minutes: number } | null = null;
  let closes: { end: string; minutes: number } | null = null;
  const net: { currency: string; amount: number }[] = [];
  for (const shift of shifts) {
    const start = clock(shift.startTime);
    const end = clock(shift.endTime);
    const startMinutes = clockMinutes(start);
    const endMinutes = clockMinutes(end);
    const spanEnd = endMinutes <= startMinutes ? endMinutes + 1440 : endMinutes;
    if (!opens || startMinutes < opens.minutes) opens = { start, minutes: startMinutes };
    if (!closes || spanEnd > closes.minutes) closes = { end, minutes: spanEnd };
    if (shift.pay) {
      const code = currency(shift);
      const existing = net.find((n) => n.currency === code);
      if (existing) existing.amount += shownAmount(shift);
      else net.push({ currency: code, amount: shownAmount(shift) });
    }
  }
  return {
    shiftCount: shifts.length,
    eventCount: 0,
    opens: opens?.start ?? null,
    closes: closes ? (closes.minutes === 1440 ? "24:00" : closes.end) : null,
    closesNextDay: (closes?.minutes ?? 0) > 1440,
    net,
    hasConflict: false,
    recurringOnly: false,
  };
}

type Clocks = { startTime: string; endTime: string };

const minuteSpan = ({ startTime, endTime }: Clocks) => {
  const start = clockMinutes(startTime);
  const end = clockMinutes(endTime);
  return { start, end: end <= start ? end + 1440 : end };
};

/** Whether any friend shift and any of the viewer's own on one day share time (an end at or before the start is the next day). */
export function shiftsOverlap(friend: readonly Clocks[], own: readonly Clocks[]): boolean {
  return friend.some((a) => {
    const x = minuteSpan(a);
    return own.some((b) => {
      const y = minuteSpan(b);
      return x.start < y.end && y.start < x.end;
    });
  });
}

/** Who works on a day while superimposing: both with overlapping times, or only one of the two. */
export type DayMarker = "both" | "you" | "friend";

export function dayMarkers(
  friendByDate: ReadonlyMap<string, readonly Clocks[]>,
  ownByDate: ReadonlyMap<string, readonly Clocks[]>,
  canMarkOverlap: boolean,
): Map<string, DayMarker> {
  const markers = new Map<string, DayMarker>();
  for (const date of new Set([...friendByDate.keys(), ...ownByDate.keys()])) {
    const friend = friendByDate.get(date) ?? [];
    const own = ownByDate.get(date) ?? [];
    if (canMarkOverlap && shiftsOverlap(friend, own)) markers.set(date, "both");
    else if (friend.length > 0 && own.length === 0) markers.set(date, "friend");
    else if (own.length > 0 && friend.length === 0) markers.set(date, "you");
  }
  return markers;
}
