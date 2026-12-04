// ScheduleTimeZoneSection: the zones friends' shifts can be shown in.

/** B/lib/scheduleTimeZone.ts isScheduleTimeZone, for the zones the browser lists. */
export function isScheduleZone(zone: string): boolean {
  if (zone.length > 100) return false;
  return zone === "UTC" || /^[A-Z][A-Za-z_+-]*(?:\/[A-Z][A-Za-z0-9_+-]*)+$/.test(zone);
}

/** "UTC" and every area/city zone, sorted by name. */
export function scheduleZones(): string[] {
  const zones = new Set<string>(["UTC"]);
  const listed = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  for (const zone of listed) if (zone.includes("/") && isScheduleZone(zone)) zones.add(zone);
  return [...zones].sort((a, b) => (a === "UTC" ? -1 : b === "UTC" ? 1 : a.localeCompare(b)));
}

export const zoneLabel = (zone: string) => zone.replaceAll("_", " ");

/** The browser's zone when the schedule picker can offer it. */
export function deviceZone(): string | null {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return zone && isScheduleZone(zone) ? zone : null;
}

function offsetMinutes(zone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
}

/** Whether two zones differ in their UTC offset right now (the iOS "different time zone" hint). */
export function offsetsDiffer(a: string, b: string, at = new Date()): boolean {
  try {
    return offsetMinutes(a, at) !== offsetMinutes(b, at);
  } catch {
    return false;
  }
}
