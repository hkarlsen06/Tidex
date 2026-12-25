import { addDays, isoWeekMonday, type PricedShift, shiftGrossPay, shiftNetPay } from "@payroll";
import type { EventRow } from "@/data/reads";
import { clock, clockMinutes, endsNextDay } from "@/features/shifts/time";

/** DayPresentationItem: what one date of the schedule holds. */
export type DayItem =
  | { kind: "shift"; id: string; date: string; sortKey: string; shift: PricedShift }
  | { kind: "event"; id: string; date: string; sortKey: string; allDay: boolean; event: EventRow };

/** All-day events sort first, then by start time, then id (MixedDaySheet). */
export function compareDayItems(a: DayItem, b: DayItem): number {
  const aAllDay = a.kind === "event" && a.allDay;
  const bAllDay = b.kind === "event" && b.allDay;
  if (aAllDay !== bAllDay) return aAllDay ? -1 : 1;
  if (a.sortKey !== b.sortKey) return a.sortKey < b.sortKey ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** An event's first date inside `monthStart`, the one date the list shows it on. */
export const listDateOf = (event: Pick<EventRow, "start_date">, monthStart: string) =>
  event.start_date > monthStart ? event.start_date : monthStart;

/**
 * Every shift on its date and every event on each date it covers (an all-day event spans
 * start to end, a timed one is on one day), clipped to `start`...`end`, each date sorted.
 */
export function buildDayItems(
  shifts: readonly PricedShift[],
  events: readonly EventRow[],
  range: { start: string; end: string },
): Map<string, DayItem[]> {
  const byDate = new Map<string, DayItem[]>();
  const add = (item: DayItem) => {
    const list = byDate.get(item.date);
    if (list) list.push(item);
    else byDate.set(item.date, [item]);
  };
  for (const shift of shifts) {
    add({ kind: "shift", id: shift.shift.id, date: shift.shift.shift_date, sortKey: clock(shift.shift.start_time), shift });
  }
  for (const event of events) {
    const last = event.is_all_day ? event.end_date : event.start_date;
    const from = event.start_date < range.start ? range.start : event.start_date;
    const to = last > range.end ? range.end : last;
    for (let date = from; date <= to && daysBetween(from, date) < 400; date = addDays(date, 1)) {
      add({ kind: "event", id: event.id, date, sortKey: event.is_all_day ? "99:99" : (event.start_time ?? "99:99"), allDay: event.is_all_day, event });
    }
  }
  for (const list of byDate.values()) list.sort(compareDayItems);
  return byDate;
}

export const shiftsOf = (items: readonly DayItem[] | undefined) =>
  (items ?? []).flatMap((item) => (item.kind === "shift" ? [item.shift] : []));

export type Amount = { currency: string; amount: number };

export function addAmount(totals: Amount[], currency: string, amount: number) {
  const existing = totals.find((total) => total.currency === currency);
  if (existing) existing.amount += amount;
  else totals.push({ currency, amount });
}

export type DaySummary = {
  shiftCount: number;
  eventCount: number;
  /** Earliest start and latest end across the day's shifts, as the calendar cell shows them. */
  opens: string | null;
  closes: string | null;
  closesNextDay: boolean;
  /** After-tax pay of the shifts that count, per currency. */
  net: Amount[];
  /** Before-tax pay of the shifts that count, per currency. */
  gross: Amount[];
  /** Any shift that counts has tax on. */
  taxEnabled: boolean;
  /** The job of the shift that opens the day and of the one that closes it (the cell's workplace colours). */
  openJobId: string | null;
  closeJobId: string | null;
  hasConflict: boolean;
  /** Each shift's times in start order, for the spoken label. */
  times: { start: string; end: string; nextDay: boolean }[];
  /** The distinct workplace names in shift order; empty when the user has one job. */
  workplaces: string[];
  /** Any shift on the day is left out of the totals. */
  hasExcluded: boolean;
};

/** Where a day's shifts open and close, and the job of the shift that does (HoursData(spanning:)). Times are "HH:mm". */
export function daySpan(shifts: readonly { start: string; end: string; jobId: string | null }[]) {
  let opens: { start: string; minutes: number; jobId: string | null } | null = null;
  let closes: { end: string; minutes: number; jobId: string | null } | null = null;
  for (const { start, end, jobId } of shifts) {
    const startMinutes = clockMinutes(start);
    const endMinutes = clockMinutes(end);
    const spanEnd = endMinutes <= startMinutes ? endMinutes + 1440 : endMinutes;
    if (!opens || startMinutes < opens.minutes) opens = { start, minutes: startMinutes, jobId };
    if (!closes || spanEnd > closes.minutes) closes = { end, minutes: spanEnd, jobId };
  }
  return {
    opens: opens?.start ?? null,
    closes: closes ? (closes.minutes === 1440 ? "24:00" : closes.end) : null,
    closesNextDay: (closes?.minutes ?? 0) > 1440,
    openJobId: opens?.jobId ?? null,
    closeJobId: closes?.jobId ?? null,
  };
}

/** HoursData(spanning:) and CalendarEarningsData for one date. */
export function summarizeDay(
  items: readonly DayItem[],
  rules: {
    excluded: ReadonlySet<string>;
    conflicting: ReadonlySet<string>;
    currencyOf: (jobId: string | null) => string;
    /** The workplace's name, or null when it isn't worth naming. */
    workplaceOf?: (jobId: string | null) => string | null;
  },
): DaySummary {
  const shifts = shiftsOf(items);
  const sorted = shifts
    .map((shift) => ({ start: clock(shift.shift.start_time), end: clock(shift.shift.end_time), jobId: shift.jobId }))
    .sort((a, b) => clockMinutes(a.start) - clockMinutes(b.start));
  const net: Amount[] = [];
  const gross: Amount[] = [];
  let taxEnabled = false;
  for (const shift of shifts) {
    if (!rules.excluded.has(shift.shift.id)) {
      addAmount(net, rules.currencyOf(shift.jobId), shiftNetPay(shift));
      addAmount(gross, rules.currencyOf(shift.jobId), shiftGrossPay(shift));
      taxEnabled ||= shift.taxEnabled;
    }
  }
  return {
    shiftCount: shifts.length,
    eventCount: items.length - shifts.length,
    ...daySpan(sorted),
    net,
    gross,
    taxEnabled,
    hasConflict: shifts.some((shift) => rules.conflicting.has(shift.shift.id)),
    times: sorted.map(({ start, end }) => ({ start, end, nextDay: endsNextDay(start, end) })),
    workplaces: [...new Set(sorted.flatMap((shift) => rules.workplaceOf?.(shift.jobId) ?? []))],
    hasExcluded: shifts.some((shift) => rules.excluded.has(shift.shift.id)),
  };
}

/** An item the list shows: a day item, or the placeholder for a today without shifts. */
export type ListItem = DayItem | { kind: "today"; id: "today-placeholder"; date: string; sortKey: string };

export type WeekGroup = {
  /** "2026-W49", ISO week-year first so keys sort in time order. */
  key: string;
  weekNumber: number;
  items: ListItem[];
  /** Pay of the shifts that count, per currency, after tax where the job has tax on, as the rows show it. */
  total: Amount[];
};

/** The ISO week a date is in: its Thursday decides the week-year, and the week counts from that year's first Thursday. */
export function isoWeekKey(date: string) {
  const thursday = addDays(isoWeekMonday(date), 3);
  const year = thursday.slice(0, 4);
  const weekNumber = Math.floor((Date.parse(thursday) - Date.parse(`${year}-01-01`)) / (7 * 86_400_000)) + 1;
  return { key: `${year}-W${String(weekNumber).padStart(2, "0")}`, weekNumber };
}

/**
 * The month's list rows: its shifts (filtered to a job when `jobId` is set) and events, plus
 * today's placeholder when the current month has nothing on today. Events ignore the job filter.
 */
export function listItemsForMonth(
  byDate: ReadonlyMap<string, readonly DayItem[]>,
  month: { start: string; end: string },
  options: { jobId: string | null; today: string | null },
): ListItem[] {
  const items: ListItem[] = [];
  let todayTaken = false;
  for (const [date, dayItems] of byDate) {
    const inMonth = date >= month.start && date <= month.end;
    for (const item of dayItems) {
      if (item.kind === "shift") {
        if (!inMonth) continue;
        if (options.jobId !== null && item.shift.jobId !== options.jobId) continue;
        if (date === options.today) todayTaken = true;
        items.push(item);
      } else if (date === listDateOf(item.event, month.start) && date <= month.end) {
        if (date === options.today) todayTaken = true;
        items.push(item);
      } else if (inMonth && date === options.today) {
        todayTaken = true;
      }
    }
  }
  if (options.today && !todayTaken && options.today >= month.start && options.today <= month.end) {
    items.push({ kind: "today", id: "today-placeholder", date: options.today, sortKey: "00:00" });
  }
  return items.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind === "today" ? 1 : b.kind === "today" ? -1 : compareDayItems(a, b)));
}

/** ISO-week groups of the list rows with weekly totals; excluded shifts add nothing. */
export function groupWeeks(
  items: readonly ListItem[],
  rules: { excluded: ReadonlySet<string>; currencyOf: (jobId: string | null) => string },
): WeekGroup[] {
  const groups = new Map<string, WeekGroup>();
  for (const item of items) {
    const { key, weekNumber } = isoWeekKey(item.date);
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { key, weekNumber, items: [], total: [] }));
    group.items.push(item);
    if (item.kind === "shift" && !rules.excluded.has(item.id)) addAmount(group.total, rules.currencyOf(item.shift.jobId), shiftNetPay(item.shift));
  }
  return [...groups.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
}
