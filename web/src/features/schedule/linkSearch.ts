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
