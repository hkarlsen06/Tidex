// Which shift and event reminders fire in a time window, and what they say. Ports
// ShiftReminderPlanner, EventReminderPlanner and the two schedulers' notification text
// from ios/TidexApp/Services/Notification, with wall-clock times read in the user's
// schedule time zone instead of the phone's.

import { isNorwegian } from "./notify";
import {
  type LiveActivityRecurringShift,
  normalizeStoredTime,
  projectedRecurringShifts,
  zonedShiftRange,
} from "./shared/liveActivityScheduling";
import type { WebPushMessage } from "./webPush";
import { webRouteForPush } from "./webRoutes";

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

/** LocalNotificationPreferences.defaultReminderMinutes, which iOS uses before a row exists. */
export const DEFAULT_SHIFT_REMINDER_MINUTES = [300];
/** Shifts further away get no reminder (ShiftReminderPlanner.reducedCoverageDays). */
const REDUCED_COVERAGE_DAYS = 30;
const FULL_COVERAGE_DAYS = 14;

export type ReminderShift = { id: string; shift_date: string; start_time: string; end_time: string; updated_at: string };
export type ReminderRecurring = LiveActivityRecurringShift & { updated_at: string };
export type ReminderEvent = {
  id: string;
  start_date: string;
  end_date: string;
  is_all_day: boolean;
  start_time?: string;
  end_time?: string;
  note: string;
  notification_minutes_array?: number[];
  notification_anchor_time?: string;
  updated_at: string;
};
export type ReminderPrefs = { shift_reminders_enabled: boolean; shift_reminder_minutes_array?: number[]; updated_at: string } | null;

export type ReminderInput = {
  timeZone: string;
  prefs: ReminderPrefs;
  /** Live one-off shifts. */
  shifts: ReminderShift[];
  /** Live recurring patterns. */
  recurring: ReminderRecurring[];
  /** Live events. */
  events: ReminderEvent[];
  /** When the user's first browser subscribed, in ms. */
  subscribedAt: number;
};

type Base = { item_id: string; date: string; offset_minutes: number; fire_at: number };
export type Reminder =
  | (Base & { kind: "shift"; start_time: string; end_time: string })
  | (Base & { kind: "event"; note: string; base_time: string | null });

export type ReminderKey = Pick<Reminder, "kind" | "item_id" | "date" | "offset_minutes">;
export const sameReminder = (a: ReminderKey, b: ReminderKey) =>
  a.kind === b.kind && a.item_id === b.item_id && a.date === b.date && a.offset_minutes === b.offset_minutes;

// ---------- Wall clock ----------

const dateFormatters = new Map<string, Intl.DateTimeFormat>();
function localParts(ms: number, timeZone: string) {
  let format = dateFormatters.get(timeZone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    dateFormatters.set(timeZone, format);
  }
  return Object.fromEntries(format.formatToParts(new Date(ms)).filter((p) => p.type !== "literal").map((p) => [p.type, Number(p.value)]));
}

export function localDate(ms: number, timeZone: string) {
  const p = localParts(ms, timeZone);
  return `${String(p.year).padStart(4, "0")}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** The local wall-clock time as if it were UTC, so whole days between two instants count like Calendar does. */
function wallClock(ms: number, timeZone: string) {
  const p = localParts(ms, timeZone);
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
}

export function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Date.fromDateAndTime: a stored date and time in the zone, or null when the time doesn't parse. */
function at(date: string, time: string, timeZone: string): number | null {
  try {
    return zonedShiftRange({ shift_date: date, start_time: time, end_time: time }, timeZone).startDate.getTime();
  } catch {
    return null;
  }
}

function cleanTime(time: string | undefined) {
  if (time === undefined || time === "") return null;
  try {
    return normalizeStoredTime(time);
  } catch {
    return null;
  }
}

/** normalizedReminderMinutes: unique, non-negative, largest first. */
const normalized = (minutes: readonly number[]) =>
  [...new Set(minutes.filter((m) => Number.isInteger(m) && m >= 0))].sort((a, b) => b - a);

/** The dates whose shifts can have a reminder in the window. */
export function shiftDateRange(from: number, to: number, timeZone: string) {
  return { first: addDays(localDate(from, timeZone), -1), last: addDays(localDate(to, timeZone), REDUCED_COVERAGE_DAYS + 1) };
}

// ---------- Planning ----------

/**
 * Reminders with a fire time in (from, to]. `from` stands in for the moment iOS schedules,
 * so a fire time must be after it, as `fireDate > referenceDate` requires. A reminder whose
 * time has already passed (`now`) is dropped when its item, the preferences or the first
 * subscription changed at or after that time, because iOS would never have scheduled it.
 */
export function remindersInWindow(input: ReminderInput, window: { from: number; to: number; now: number }): Reminder[] {
  const { from, to, now } = window;
  const { timeZone } = input;
  const inWindow = (fireAt: number, changedAt: number) => fireAt > from && fireAt <= to && (fireAt > now || changedAt < fireAt);
  const changed = (...times: (string | number | undefined)[]) =>
    Math.max(...times.map((t) => (t === undefined ? 0 : typeof t === "number" ? t : Date.parse(t) || 0)));
  const reminders: Reminder[] = [];

  const prefs = input.prefs;
  const shiftMinutes = normalized(prefs?.shift_reminder_minutes_array ?? DEFAULT_SHIFT_REMINDER_MINUTES);
  if ((prefs?.shift_reminders_enabled ?? true) && shiftMinutes.length > 0) {
    const range = shiftDateRange(from, to, timeZone);
    const dates: string[] = [];
    for (let d = range.first; d <= range.last; d = addDays(d, 1)) dates.push(d);
    // One-off shifts and recurring occurrences, as SharingComputeCore lists them for the widget.
    const shifts = new Map<string, ReminderShift>();
    for (const s of input.shifts) if (s.shift_date >= range.first && s.shift_date <= range.last) shifts.set(s.id, s);
    for (const r of input.recurring) {
      for (const v of projectedRecurringShifts([r], dates)) if (!shifts.has(v.id)) shifts.set(v.id, { ...v, updated_at: r.updated_at });
    }
    for (const shift of shifts.values()) {
      const start = at(shift.shift_date, shift.start_time, timeZone);
      const startTime = cleanTime(shift.start_time);
      const endTime = cleanTime(shift.end_time);
      if (start === null || startTime === null || endTime === null || start <= from) continue;
      const daysUntil = Math.floor((wallClock(start, timeZone) - wallClock(from, timeZone)) / DAY_MS);
      const offsets =
        daysUntil <= FULL_COVERAGE_DAYS ? shiftMinutes : daysUntil <= REDUCED_COVERAGE_DAYS ? shiftMinutes.slice(-1) : [];
      const changedAt = changed(shift.updated_at, prefs?.updated_at, input.subscribedAt);
      for (const m of offsets) {
        const fireAt = start - m * MINUTE_MS;
        if (!inWindow(fireAt, changedAt)) continue;
        reminders.push({
          kind: "shift",
          item_id: shift.id,
          date: shift.shift_date,
          offset_minutes: m,
          fire_at: fireAt,
          start_time: startTime,
          end_time: endTime,
        });
      }
    }
  }

  for (const event of input.events) {
    const minutes = normalized(event.notification_minutes_array ?? []);
    if (minutes.length === 0) continue;
    const end = event.is_all_day
      ? at(addDays(event.end_date, 1), "00:00", timeZone)
      : event.end_time === undefined
        ? null
        : at(event.end_date, event.end_time, timeZone);
    if (end !== null && end <= from) continue;
    const baseTime = event.is_all_day ? event.notification_anchor_time : event.start_time;
    if (baseTime === undefined) continue;
    const base = at(event.start_date, baseTime, timeZone);
    if (base === null) continue;
    const changedAt = changed(event.updated_at, input.subscribedAt);
    for (const m of minutes) {
      const fireAt = base - m * MINUTE_MS;
      if (!inWindow(fireAt, changedAt)) continue;
      reminders.push({
        kind: "event",
        item_id: event.id,
        date: event.start_date,
        offset_minutes: m,
        fire_at: fireAt,
        note: event.note,
        base_time: cleanTime(baseTime) ?? (baseTime === "" ? null : baseTime),
      });
    }
  }

  return reminders.sort((a, b) => a.fire_at - b.fire_at || a.item_id.localeCompare(b.item_id) || a.offset_minutes - b.offset_minutes);
}

// ---------- Text ----------

// From ios/Resources/Localization/App/Localizable.xcstrings: notification.untilNextShift,
// notification.atTime, notification.reminder.*, common.today, common.tomorrow,
// common.hours.short and common.min.short.
const copy = {
  en: {
    untilNextShift: "until next shift",
    at: "at",
    today: "Today",
    tomorrow: "Tomorrow",
    oneDay: "1 day",
    twoDays: "2 days",
    hoursShort: "h",
    minShort: "min",
    minutes: (n: number) => `${n} ${n === 1 ? "minute" : "minutes"}`,
    hours: (n: number) => `${n} ${n === 1 ? "hour" : "hours"}`,
  },
  nb: {
    untilNextShift: "til neste vakt",
    at: "kl.",
    today: "I dag",
    tomorrow: "I morgen",
    oneDay: "1 dag",
    twoDays: "2 dager",
    hoursShort: "t",
    minShort: "min",
    minutes: (n: number) => `${n} ${n === 1 ? "minutt" : "minutter"}`,
    hours: (n: number) => `${n} ${n === 1 ? "time" : "timer"}`,
  },
};
type Language = keyof typeof copy;

/** ShiftReminderScheduler.formatTimeRemaining */
function timeRemaining(minutes: number, l: Language) {
  const c = copy[l];
  if (minutes === 1440) return c.oneDay;
  if (minutes === 2880) return c.twoDays;
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours === 0) return c.minutes(mins);
  if (mins === 0) return c.hours(hours);
  return `${hours} ${c.hoursShort} ${mins} ${c.minShort}`;
}

/** formatDayText: today or tomorrow from the fire time, else "Monday 7 December" in the app's language. */
function dayText(date: string, fireAt: number, timeZone: string, l: Language) {
  const today = localDate(fireAt, timeZone);
  if (date === today) return copy[l].today;
  if (date === addDays(today, 1)) return copy[l].tomorrow;
  const text = new Intl.DateTimeFormat(l, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(`${date}T12:00:00Z`),
  );
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The push for a reminder, in Norwegian for Norwegian accounts and English for everyone else. */
export function reminderMessage(r: Reminder, locale: string | undefined, timeZone: string): WebPushMessage {
  const l: Language = isNorwegian(locale) ? "nb" : "en";
  const day = dayText(r.date, r.fire_at, timeZone, l);
  const id = `${r.kind}:${r.item_id}:${r.date}:${r.offset_minutes}:${r.fire_at}`;
  if (r.kind === "shift") {
    return {
      title: `${timeRemaining(r.offset_minutes, l)} ${copy[l].untilNextShift}`,
      body: `${day} ${copy[l].at} ${r.start_time}-${r.end_time}`,
      tag: `shift-reminder:${r.item_id}:${r.offset_minutes}`,
      url: webRouteForPush("shift_reminder", { shift_id: r.item_id, shift_date: r.date }),
      id,
    };
  }
  return {
    title: r.note,
    body: r.base_time === null ? day : `${day} • ${r.base_time}`,
    tag: `event-reminder:${r.item_id}:${r.offset_minutes}`,
    url: webRouteForPush("event_reminder", { event_id: r.item_id, event_start_date: r.date }),
    id,
  };
}
