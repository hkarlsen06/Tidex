import { storedEndTime } from "./time";

// The iOS time field (TimeInputTextField, NumericTimeInput): four digits become HH:MM, a
// partial entry completes when the field loses focus, and 24:00 is only a valid end of day.

/** "HH:mm", with 24:00 kept as 00:00 the way the iOS pickers hold it. */
export type Hhmm = string;

export const digitsOf = (text: string) => text.replace(/\D/g, "");

/** TimeInputTextField's formatTimeInput: "0930" becomes "09:30", a partial entry stays as typed. */
export const formatTimeDigits = (digits: string) => (digits.length <= 2 ? digits : `${digits.slice(0, 2)}:${digits.slice(2)}`);

const pad = (n: number) => String(n).padStart(2, "0");

/** The time a typed "H:M" text means, or null when it is not a time. 24:00 reads as 00:00. */
export function parseTime(text: string): Hhmm | null {
  const match = /^(\d{1,2}):(\d{1,2})$/.exec(text);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 24 || minutes > 59 || (hours === 24 && minutes !== 0)) return null;
  return `${pad(hours === 24 ? 0 : hours)}:${pad(minutes)}`;
}

/** What a field shows for a held time: an end of 00:00 reads as 24:00. */
export const timeText = (value: Hhmm | null, field: "start" | "end") => (value === null ? "" : field === "end" && value === "00:00" ? "24:00" : value);

/** One to three typed digits as the time they stand for: "9" is 09:00, "143" is 14:30, "930" is 09:30. */
export function completeTimeDigits(digits: string): { text: string; value: Hhmm } | null {
  let text: string;
  if (digits.length === 1) text = `0${digits}:00`;
  else if (digits.length === 2) text = `${digits}:00`;
  else if (digits.length === 3) text = Number(digits.slice(0, 2)) <= 23 ? `${digits.slice(0, 2)}:${digits.slice(2)}0` : `0${digits[0]}:${digits.slice(1)}`;
  else return null;
  const value = parseTime(text);
  return value === null ? null : { text, value };
}

/**
 * The time a field holds while it is typed in: what the digits so far would complete to, so a save
 * or a pay preview doesn't wait for the field to lose focus. A lone 0, 1 or 2 is the start of a
 * two-digit hour, so it holds none yet.
 */
export function heldTime(digits: string): Hhmm | null {
  if (digits.length === 4) return parseTime(formatTimeDigits(digits));
  return /^[012]?$/.test(digits) ? null : (completeTimeDigits(digits)?.value ?? null);
}

export type TimePair = { start: string; end: string; count: number };

/** The user's own start-end pairs by use, most used first, as RecentTimesChips counts them. */
export function timePairCounts(rows: readonly { start_time: string; end_time: string }[]): TimePair[] {
  const counts = new Map<string, TimePair>();
  for (const row of rows) {
    const start = row.start_time.trim();
    const end = row.end_time.trim();
    if (!start || !end) continue;
    const key = `${start}-${end}`;
    const pair = counts.get(key);
    if (pair) pair.count += 1;
    else counts.set(key, { start, end, count: 1 });
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || `${a.start}-${a.end}`.localeCompare(`${b.start}-${b.end}`));
}

export const MAX_TIME_CHIPS = 5;
/** The single-shift hint shows until the user has this many distinct pairs. */
export const TIME_HINT_PAIRS = 3;

/** Whether the typed times are the pair, comparing the way shifts store them. */
export const isPairActive = (pair: { start: string; end: string }, start: Hhmm | null, end: Hhmm | null) =>
  start !== null && end !== null && pair.start === start && pair.end === storedEndTime(end, start);

/** The times a pair puts in the fields: a stored 24:00 end is held as 00:00. */
export const pairTimes = (pair: { start: string; end: string }) => ({
  start: parseTime(pair.start),
  end: parseTime(pair.end),
});
