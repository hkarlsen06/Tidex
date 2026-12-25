// Shift times are wall-clock "HH:mm" strings, as ShiftSchedule.swift stores them. An end at
// or before the start is on the next day; a shift ending at midnight is stored as "24:00".

const MINUTES_PER_DAY = 24 * 60;

/** "08:00:00+00" (a recurring row's timetz) or "08:00" as "08:00". */
export const clock = (time: string) => time.slice(0, 5);

/** ShiftSchedule.storedEndTime: an end of 00:00 after a later start stays on the shift's own day. */
export const storedEndTime = (end: string, start: string) => (end === "00:00" && start !== "00:00" ? "24:00" : end);

/** An end time as shown: midnight reads 24:00, so a legacy "00:00" end shows as the end of its day. */
export const endTimeText = (end: string) => {
  const time = clock(end);
  return time === "00:00" ? "24:00" : time;
};

export function clockMinutes(time: string): number {
  const [hours, minutes] = clock(time).split(":").map(Number);
  return (hours ?? 0) * 60 + (minutes ?? 0);
}

/** Minutes after midnight as "HH:mm", 1440 as "24:00". */
export const formatMinutes = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** Length in minutes; an end at or before the start runs past midnight. */
export function shiftLengthMinutes(start: string, end: string): number {
  const length = (clockMinutes(end) - clockMinutes(start)) % MINUTES_PER_DAY;
  return length <= 0 ? length + MINUTES_PER_DAY : length;
}

/** Whether the end falls on the next day: an end at or before the start, except midnight, which closes the start's day. */
export const endsNextDay = (start: string, end: string) => clockMinutes(end) % MINUTES_PER_DAY !== 0 && clockMinutes(end) <= clockMinutes(start);
