import { currentLocale } from "@/i18n";
import { clockMinutes } from "./time";

const pad = (value: number) => String(value).padStart(2, "0");

/** "14:30", always 24-hour like iOS's fixed HH:mm; a stored "24:00" end stays "24:00". */
export function formatClock(time: string): string {
  const minutes = clockMinutes(time);
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

export const formatTimeRange = (start: string, end: string) => `${formatClock(start)}–${formatClock(end)}`;

/** Hours as the iOS cells show them: "7.5" style, one decimal, trailing zero dropped. */
export function formatHours(hours: number): string {
  return new Intl.NumberFormat(currentLocale(), { maximumFractionDigits: 1, roundingMode: "halfEven" }).format(hours);
}
