// Port of ios/TidexApp/Features/CalendarImport/ICSShiftParser.swift. Keep the two in step.
// Only timed VEVENTs with a DTEND become shifts. RRULE and DURATION are ignored on purpose.

/** A timed event from an employer calendar, in the shape Tidex stores shifts. */
export type CalendarImportShift = {
  /** Instants, in ms since the epoch. */
  start: number;
  end: number;
  /** Shift date in the import zone, YYYY-MM-DD. */
  date: string;
  /** HH:mm. */
  startTime: string;
  /** HH:mm, or "24:00" when the shift ends at midnight, like manual shifts. */
  endTime: string;
  title: string | null;
  /** "date startTime endTime": how a shift is matched against shifts already in Tidex. */
  id: string;
};

type Property = { name: string; params: Map<string, string>; value: string };

const DAY_MS = 24 * 60 * 60 * 1000;

/** The zone floating times and unknown TZIDs are read in, like `TimeZone.current` on iOS. */
export const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

const formatters = new Map<string, Intl.DateTimeFormat | null>();

function formatterFor(zone: string): Intl.DateTimeFormat | null {
  let formatter = formatters.get(zone);
  if (formatter === undefined) {
    try {
      formatter = new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
    } catch {
      formatter = null;
    }
    formatters.set(zone, formatter);
  }
  return formatter;
}

type Wall = { year: number; month: number; day: number; hour: number; minute: number; second: number };

function wallClock(instant: number, zone: string): Wall {
  const parts = formatterFor(zone)!.formatToParts(instant);
  const n = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)!.value);
  return { year: n("year"), month: n("month"), day: n("day"), hour: n("hour"), minute: n("minute"), second: n("second") };
}

const wallAsUtc = (w: Wall) => Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);

/** Milliseconds the zone is ahead of UTC at `instant`. */
const offsetAt = (instant: number, zone: string) => wallAsUtc(wallClock(instant, zone)) - Math.floor(instant / 1000) * 1000;

/**
 * The instant at which the zone's clock reads the given wall time. An hour that happens twice
 * (clocks go back) takes the first; an hour that never happens (clocks go forward) lands
 * after the gap, like Foundation's Calendar.date(from:).
 */
function instantFromWall(wall: number, zone: string): number {
  if (zone === "UTC") return wall;
  const before = offsetAt(wall - DAY_MS, zone);
  const after = offsetAt(wall + DAY_MS, zone);
  const early = wall - before;
  const late = wall - after;
  // A candidate is right when the zone really has that offset at the candidate instant.
  const earlyValid = offsetAt(early, zone) === before;
  const lateValid = offsetAt(late, zone) === after;
  if (earlyValid && lateValid) return Math.min(early, late);
  if (earlyValid) return early;
  if (lateValid) return late;
  return early;
}

/** Olson names like "Europe/Oslo", also with a vendor path in front. Windows names are unknown. */
function knownTimeZone(identifier: string): string | null {
  if (formatterFor(identifier)) return identifier;
  const tail = identifier.split("/").slice(-2).join("/");
  return formatterFor(tail) ? tail : null;
}

/** RFC 5545 line unfolding. A line starting with a space or tab continues the previous one. */
function unfoldedLines(text: string): string[] {
  const lines: string[] = [];
  for (const raw of text.split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/)) {
    if (raw === "") continue;
    if ((raw[0] === " " || raw[0] === "\t") && lines.length > 0) lines[lines.length - 1] += raw.slice(1);
    else lines.push(raw);
  }
  return lines;
}

function property(line: string): Property | null {
  let inQuotes = false;
  let colon = -1;
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] === '"') inQuotes = !inQuotes;
    else if (line[i] === ":" && !inQuotes) {
      colon = i;
      break;
    }
  }
  if (colon < 0) return null;
  const head = line.slice(0, colon).split(";").filter((part) => part !== "");
  if (head.length === 0) return null;
  const params = new Map<string, string>();
  for (const param of head.slice(1)) {
    const eq = param.indexOf("=");
    if (eq <= 0 || eq === param.length - 1) continue;
    params.set(param.slice(0, eq).toUpperCase(), param.slice(eq + 1).replace(/^"+|"+$/g, ""));
  }
  return { name: head[0].toUpperCase(), params, value: line.slice(colon + 1) };
}

const trimSpaces = (s: string) => s.replace(/^[\p{Zs}\t]+|[\p{Zs}\t]+$/gu, "");

/** DATE-TIME as UTC ("...Z"), with TZID, or floating. All-day DATE values give null. Seconds are dropped. */
function instantOf(prop: Property, defaultZone: string): number | null {
  if (prop.params.get("VALUE")?.toUpperCase() === "DATE") return null;
  let value = trimSpaces(prop.value).toUpperCase();
  const tzid = prop.params.get("TZID");
  let zone = (tzid === undefined ? null : knownTimeZone(tzid)) ?? defaultZone;
  if (value.endsWith("Z")) {
    value = value.slice(0, -1);
    zone = "UTC";
  }
  const parts = value.split("T").filter((part) => part !== "");
  if (parts.length !== 2) return null;
  const [day, time] = parts;
  if (day.length !== 8 || (time.length !== 4 && time.length !== 6)) return null;
  if (!/^\d+$/.test(day) || !/^\d+$/.test(time.slice(0, 4))) return null;
  const wall = Date.UTC(
    Number(day.slice(0, 4)),
    Number(day.slice(4, 6)) - 1,
    Number(day.slice(6, 8)),
    Number(time.slice(0, 2)),
    Number(time.slice(2, 4)),
  );
  return instantFromWall(wall, zone);
}

const pad = (n: number) => String(n).padStart(2, "0");

function unescapedText(value: string): string {
  return trimSpaces(
    value
      .replaceAll("\\n", " ")
      .replaceAll("\\N", " ")
      .replaceAll("\\,", ",")
      .replaceAll("\\;", ";")
      .replaceAll("\\\\", "\\"),
  );
}

function shiftFrom(event: Map<string, Property>, zone: string): CalendarImportShift | null {
  const startProperty = event.get("DTSTART");
  const endProperty = event.get("DTEND");
  if (event.get("STATUS")?.value.toUpperCase() === "CANCELLED" || !startProperty || !endProperty) return null;
  const start = instantOf(startProperty, zone);
  const end = instantOf(endProperty, zone);
  if (start === null || end === null) return null;
  const duration = end - start;
  if (!(duration > 0 && duration < DAY_MS)) return null;

  const from = wallClock(start, zone);
  const to = wallClock(end, zone);
  const startTime = `${pad(from.hour)}:${pad(from.minute)}`;
  let endTime = `${pad(to.hour)}:${pad(to.minute)}`;
  if (endTime === "00:00" && startTime !== "00:00") endTime = "24:00";
  if (startTime === endTime) return null;

  const date = `${String(from.year).padStart(4, "0")}-${pad(from.month)}-${pad(from.day)}`;
  const summary = event.get("SUMMARY");
  const title = summary ? unescapedText(summary.value) : "";
  return { start, end, date, startTime, endTime, title: title === "" ? null : title, id: `${date} ${startTime} ${endTime}` };
}

/**
 * Shifts in the feed, sorted by start and without repeats of the same date and times.
 * Floating times and unknown TZIDs are read in `timeZone`, which is also the zone the
 * shift date and times are given in.
 */
export function shiftsFromICS(ics: string, timeZone: string = browserTimeZone()): CalendarImportShift[] {
  const byId = new Map<string, CalendarImportShift>();
  let event: Map<string, Property> | null = null;
  let nestedDepth = 0;

  for (const line of unfoldedLines(ics)) {
    const upper = line.toUpperCase();
    if (upper === "BEGIN:VEVENT") {
      event = new Map();
      nestedDepth = 0;
    } else if (upper === "END:VEVENT") {
      const parsed = event && shiftFrom(event, timeZone);
      if (parsed && !byId.has(parsed.id)) byId.set(parsed.id, parsed);
      event = null;
    } else if (event) {
      // Skip properties of VALARM and other blocks nested in the event.
      if (upper.startsWith("BEGIN:")) nestedDepth += 1;
      else if (upper.startsWith("END:")) nestedDepth -= 1;
      else if (nestedDepth === 0) {
        const prop = property(line);
        if (prop && !event.has(prop.name)) event.set(prop.name, prop);
      }
    }
  }
  return [...byId.values()].sort((a, b) => a.start - b.start || a.end - b.end);
}

/** Text of an uploaded file: UTF-8, else Latin-1, like the iOS fetch. */
export function decodeICS(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("iso-8859-1").decode(bytes);
  }
}
