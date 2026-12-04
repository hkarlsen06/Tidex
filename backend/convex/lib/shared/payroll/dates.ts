// Calendar dates as YYYY-MM-DD strings, and the device-calendar arithmetic the app's
// SharingComputeCore does with `TimeZone.current`, here with an explicit IANA time zone.

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

/** A real calendar date in YYYY-MM-DD form. */
export function isValidISODate(value: unknown): value is string {
  const match = typeof value === "string" ? DATE.exec(value) : null;
  if (match === null) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toISOString().slice(0, 10) === value;
}

export function addDays(date: string, days: number): string {
  const shifted = new Date(`${date}T00:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function formatYMD(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function monthStart(year: number, month: number): string {
  return formatYMD(year, month, 1);
}

export function monthEnd(year: number, month: number): string {
  return formatYMD(year, month, daysInMonth(year, month));
}

export type YearMonth = { year: number; month: number };

export function previousYearMonth({ year, month }: YearMonth): YearMonth {
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
}

export function nextYearMonth({ year, month }: YearMonth): YearMonth {
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
}

export function daysBetween(fromISO: string, toISO: string): number {
  return Math.round((Date.parse(`${toISO}T00:00:00Z`) - Date.parse(`${fromISO}T00:00:00Z`)) / DAY_MS);
}

/** 1 = Monday ... 7 = Sunday. */
export function isoWeekday(dateISO: string): number {
  return ((new Date(`${dateISO}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
}

/** The Monday of the ISO week holding `dateISO`. */
export function isoWeekMonday(dateISO: string): string {
  return addDays(dateISO, 1 - isoWeekday(dateISO));
}

/** Every (year, month) from the month of `startDate` to the month of `endDate`. */
export function monthsInRange(startDate: string, endDate: string): YearMonth[] {
  const end = { year: Number(endDate.slice(0, 4)), month: Number(endDate.slice(5, 7)) };
  const months: YearMonth[] = [];
  for (
    let ym = { year: Number(startDate.slice(0, 4)), month: Number(startDate.slice(5, 7)) };
    ym.year < end.year || (ym.year === end.year && ym.month <= end.month);
    ym = nextYearMonth(ym)
  ) {
    months.push(ym);
  }
  return months;
}

/**
 * The calendar the weekly overtime walk runs on. Instants are `Date`s; a day starts at local
 * midnight and a shift's minute offsets count elapsed time from that midnight, as in the app.
 */
export type PayCalendar = {
  /** Local midnight of a calendar date, or null for an invalid date. */
  dateStart(dateISO: string): Date | null;
  /** Start of the local day holding `instant`. */
  dayStart(instant: Date): Date;
  /** The local midnight `days` calendar days after the local midnight `dayStart`. */
  addDays(dayStart: Date, days: number): Date;
  /** Local calendar date of `instant`. */
  isoDate(instant: Date): string;
  /** 1 = Monday ... 7 = Sunday, in local time. */
  weekday(instant: Date): number;
  /** Local midnight starting the ISO week holding `instant`. */
  isoWeekStart(instant: Date): Date;
};

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let cached = formatters.get(timeZone);
  if (cached === undefined) {
    cached = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(timeZone, cached);
  }
  return cached;
}

export type WallClock = { year: number; month: number; day: number; hour: number; minute: number; second: number };

function wallClock(instantMs: number, timeZone: string): WallClock {
  const parts: Record<string, number> = {};
  for (const part of formatter(timeZone).formatToParts(new Date(instantMs))) {
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  }
  return {
    year: parts.year!,
    month: parts.month!,
    day: parts.day!,
    hour: parts.hour === 24 ? 0 : parts.hour!,
    minute: parts.minute!,
    second: parts.second!,
  };
}

/** Milliseconds the zone is ahead of UTC at an instant. */
function offsetMs(instantMs: number, timeZone: string): number {
  const wall = wallClock(instantMs, timeZone);
  const asUTC = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  return asUTC - Math.floor(instantMs / 1000) * 1000;
}

/**
 * The instant of a local wall-clock time, resolved as Foundation's `Calendar.date(from:)` does:
 * a time skipped by a spring-forward change moves later by the gap, and a time repeated by a
 * fall-back change takes its first occurrence.
 */
export function zonedInstant(
  timeZone: string,
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
): Date {
  const wall = Date.UTC(year, month - 1, day, hour, minute, second);
  const before = offsetMs(wall - DAY_MS, timeZone);
  const after = offsetMs(wall + DAY_MS, timeZone);
  const valid = [wall - before, wall - after].filter((instant) => offsetMs(instant, timeZone) === wall - instant);
  return new Date(valid.length > 0 ? Math.min(...valid) : wall - before);
}

/** Local date and time of an instant in an IANA time zone. */
export function zonedWallClock(instant: Date, timeZone: string): WallClock {
  return wallClock(instant.getTime(), timeZone);
}

/** Local calendar date of an instant in an IANA time zone. */
export function zonedISODate(instant: Date, timeZone: string): string {
  const wall = wallClock(instant.getTime(), timeZone);
  return formatYMD(wall.year, wall.month, wall.day);
}

export function zonedCalendar(timeZone: string): PayCalendar {
  const dateStart = (dateISO: string): Date | null =>
    isValidISODate(dateISO)
      ? zonedInstant(timeZone, Number(dateISO.slice(0, 4)), Number(dateISO.slice(5, 7)), Number(dateISO.slice(8, 10)))
      : null;
  const isoDate = (instant: Date) => zonedISODate(instant, timeZone);
  return {
    dateStart,
    dayStart: (instant) => dateStart(isoDate(instant))!,
    addDays: (dayStart, days) => dateStart(addDays(isoDate(dayStart), days))!,
    isoDate,
    weekday: (instant) => isoWeekday(isoDate(instant)),
    isoWeekStart: (instant) => dateStart(isoWeekMonday(isoDate(instant)))!,
  };
}

export function addMinutesTo(instant: Date, minutes: number): Date {
  return new Date(instant.getTime() + minutes * MINUTE_MS);
}

export function minutesBetween(start: Date, end: Date): number {
  return (end.getTime() - start.getTime()) / MINUTE_MS;
}
