import type { RecurringDraft } from "@convex/lib/shared/recurring/types";
import { generateVirtualShiftsForMonth } from "@convex/lib/shared/recurring/utils";
import type { RecurringShiftRow } from "@/data/reads";
import type { AddMode } from "@/features/add/model";

// What a push or `tidex://` link puts in a route's search.

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * A day that exists, in a year the calendars can draw. A link is typed by anyone, and a date such as
 * 2026-13-45 or 9999-12-31 has the shape of one but throws in the date math of the screen it opens.
 */
export function isRealDate(value: unknown): value is string {
  const [, year, month, day] = (typeof value === "string" && ISO_DATE.exec(value)) || [];
  if (!year || Number(year) < 1970 || Number(year) > 2199) return false;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return date.toISOString().slice(0, 10) === value;
}

/** A search value that holds a list: `a,b,c` as the push payload writes it, or the router's own array. */
function list(value: unknown): string[] {
  const items = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [];
  return items.flatMap((item) => (typeof item === "string" && item.trim() !== "" ? [item.trim()] : []));
}

/** The dates (YYYY-MM-DD, sorted) a link names; anything that isn't a date is dropped. */
export const linkDates = (value: unknown) => [...new Set(list(value).filter(isRealDate))].sort();

export type ScheduleLink = { dates?: string[]; shiftIds?: string[]; action?: "highlight" };

/** /schedule?dates=&shiftIds=&action=highlight, as a shift reminder or a `tidex://shifts` link writes it. */
export function parseScheduleSearch(search: Record<string, unknown>): ScheduleLink {
  const dates = linkDates(search.dates);
  const shiftIds = list(search.shiftIds);
  return {
    ...(dates.length > 0 ? { dates } : {}),
    ...(shiftIds.length > 0 ? { shiftIds } : {}),
    ...(search.action === "highlight" ? { action: "highlight" as const } : {}),
  };
}

/** A recurring occurrence's id, `virtual-<pattern id>-<date>`. */
const OCCURRENCE_ID = /^virtual-(.+)-(\d{4}-\d{2}-\d{2})$/;

export type LinkPattern = Pick<RecurringShiftRow, "id" | "repeat_interval_weeks" | "selected_days" | "end_condition" | "exclusions">;

/** The occurrence's date when one of the viewer's patterns falls on it, as the pay engine projects them for Schedule. */
function occurrenceDate(id: string, patterns: readonly LinkPattern[]): string | undefined {
  const [, patternId, date] = OCCURRENCE_ID.exec(id) ?? [];
  const pattern = patterns.find((p) => p.id === patternId);
  if (!pattern || !date) return undefined;
  const occurrences = generateVirtualShiftsForMonth(
    { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) },
    {
      start_time: "00:00",
      end_time: "00:00",
      repeat_interval_weeks: pattern.repeat_interval_weeks as RecurringDraft["repeat_interval_weeks"],
      selected_days: pattern.selected_days,
      end_condition: pattern.end_condition ?? null,
      exclusions: pattern.exclusions ?? [],
    },
  );
  return occurrences.some((o) => o.date === date) ? date : undefined;
}

/**
 * The days a Schedule link opens on, sorted: its dates, else the dates of the shifts it names,
 * as ShiftsView.handleDeepLink finds a link's day from its shift. A shift counts only when the
 * viewer has it, stored or as an occurrence of one of their patterns. Undefined while those
 * load. Empty when the link names no day the viewer has.
 */
export function linkedDays(
  link: ScheduleLink,
  stored: readonly { id: string; shift_date: string }[] | null | undefined,
  patterns: readonly LinkPattern[] | null | undefined,
): string[] | undefined {
  if (link.dates) return link.dates;
  if (!link.shiftIds) return [];
  if (!stored || !patterns) return undefined;
  const dates = new Map(stored.map((shift) => [shift.id, shift.shift_date]));
  return linkDates(link.shiftIds.map((id) => dates.get(id) ?? occurrenceDate(id, patterns)));
}

export type AddLink = { mode?: AddMode; date?: string };

const ADD_MODES: Record<string, AddMode> = {
  single: "single", shift: "single", shifts: "single", vakt: "single", vaktskift: "single",
  event: "events", events: "events", calendar: "events", private_event: "events", privat: "events", avtale: "events",
  recurring: "recurring", recurring_shift: "recurring", recurring_shifts: "recurring", fast: "recurring", faste: "recurring",
  fast_vakt: "recurring", gjentakende: "recurring", gjentakende_vakt: "recurring",
};

/** /add?mode=&date=, as a smart prompt or a `tidex://add` link writes it (AppDeepLinkResolver.addShiftMode). */
export function parseAddSearch(search: Record<string, unknown>): AddLink {
  const [date] = linkDates(search.date);
  const token = typeof search.mode === "string" ? search.mode.trim().toLowerCase().replace(/[- ]/g, "_") : "";
  const mode = Object.hasOwn(ADD_MODES, token) ? ADD_MODES[token] : undefined;
  return { ...(mode ? { mode } : {}), ...(date ? { date } : {}) };
}
