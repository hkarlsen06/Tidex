import type { AddMode } from "@/features/add/model";

// What a push or `tidex://` link puts in a route's search.

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A search value that holds a list: `a,b,c` as the push payload writes it, or the router's own array. */
function list(value: unknown): string[] {
  const items = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [];
  return items.flatMap((item) => (typeof item === "string" && item.trim() !== "" ? [item.trim()] : []));
}

/** The dates (YYYY-MM-DD, sorted) a link names; anything that isn't a date is dropped. */
export const linkDates = (value: unknown) => [...new Set(list(value).filter((d) => ISO_DATE.test(d)))].sort();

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

/** A recurring occurrence's id, `virtual-<pattern id>-<date>`, ends in its date. */
const OCCURRENCE_ID = /^virtual-.+-(\d{4}-\d{2}-\d{2})$/;

/**
 * The days a Schedule link opens on, sorted: its dates, else the dates of the shifts it names,
 * as ShiftsView.handleDeepLink finds a link's day from its shift. Undefined while the viewer's
 * stored shifts load. Empty when the link names no day the viewer has.
 */
export function linkedDays(link: ScheduleLink, stored: readonly { id: string; shift_date: string }[] | null | undefined): string[] | undefined {
  if (link.dates) return link.dates;
  if (!link.shiftIds) return [];
  if (!stored) return undefined;
  const dates = new Map(stored.map((shift) => [shift.id, shift.shift_date]));
  return linkDates(link.shiftIds.map((id) => dates.get(id) ?? OCCURRENCE_ID.exec(id)?.[1]));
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
