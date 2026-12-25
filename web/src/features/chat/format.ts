import { currentLocale, t } from "@/i18n";

const formatters = new Map<string, Intl.DateTimeFormat>();
function dateFormat(key: string, options: Intl.DateTimeFormatOptions) {
  const id = `${currentLocale()}|${key}`;
  let formatter = formatters.get(id);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(currentLocale(), options);
    formatters.set(id, formatter);
  }
  return formatter;
}

export const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
export const dayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

/** The day separator: Today, Yesterday, else weekday, day and month, with the year when it isn't this year. */
export function dayLabel(day: Date, now = new Date()): string {
  const today = startOfDay(now);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const start = startOfDay(day);
  if (start.getTime() === today.getTime()) return t("common.today");
  if (start.getTime() === yesterday.getTime()) return t("common.yesterday");
  if (day.getFullYear() === now.getFullYear()) {
    return dateFormat("day", { weekday: "long", day: "numeric", month: "long" }).format(day);
  }
  return dateFormat("dayYear", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(day);
}

/** HH:mm in 24-hour time, as the iOS time reveal shows it. */
export const clockTime = (date: Date) =>
  `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;

/** The message menu's time: day, short month, hour and minute in the user's locale. */
export const menuTime = (date: Date) =>
  dateFormat("menu", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(date);

/**
 * FriendCardMessagePreviewTimestampFormatter: "now" under a minute, else the largest calendar
 * unit in short form with the spaces removed ("5m", "2h", "3d", "1w", "2mths", "1y").
 */
export function relativeTime(date: Date, now = new Date()): string {
  if (now.getTime() - date.getTime() < 60_000) return t("common.now");
  const add = (d: Date, years: number, months: number) =>
    new Date(d.getFullYear() + years, d.getMonth() + months, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());
  let years = 0;
  while (add(date, years + 1, 0) <= now) years++;
  let months = 0;
  while (add(date, years, months + 1) <= now) months++;
  const rest = now.getTime() - add(date, years, months).getTime();
  const days = Math.floor(rest / 86_400_000);
  const weeks = Math.floor(days / 7);
  const hours = Math.floor(rest / 3_600_000);
  const minutes = Math.floor(rest / 60_000);
  const [value, unit]: [number, Intl.NumberFormatOptions["unit"]] =
    years > 0
      ? [years, "year"]
      : months > 0
        ? [months, "month"]
        : weeks > 0
          ? [weeks, "week"]
          : days > 0
            ? [days, "day"]
            : hours > 0
              ? [hours, "hour"]
              : [Math.max(1, minutes), "minute"];
  const text = new Intl.NumberFormat(currentLocale(), {
    style: "unit",
    unit,
    unitDisplay: unit === "month" ? "short" : "narrow",
  }).format(value);
  const compact = text.replace(/\s+/g, "");
  return unit === "month" ? compact.replaceAll(".", "") : compact;
}

/** The first word of a display name. */
export const firstName = (name: string | null | undefined) => (name ?? "").trim().split(/\s+/)[0] ?? "";

/** iOS chat initials: first letters of the first two words, else the first two letters, else "?". */
export function chatInitials(name: string | null | undefined): string {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return "?";
  const words = trimmed.split(/\s+/).slice(0, 2);
  if (words.length >= 2) return words.map((w) => [...w][0] ?? "").join("").toLocaleUpperCase();
  return [...trimmed].slice(0, 2).join("").toLocaleUpperCase();
}

export type PreviewKind = "text" | "image" | "shift_snapshot" | "unknown";

/** What a message's preview shows, in the order iOS picks it: text, a shared shift, then images. */
export function previewKind(message: { body: string | null; attachments: readonly unknown[] }, isShiftSnapshot: boolean): PreviewKind {
  if ((message.body ?? "").trim()) return "text";
  if (isShiftSnapshot) return "shift_snapshot";
  return message.attachments.length > 0 ? "image" : "unknown";
}

/** A one-line preview of a message for the inbox and toasts (FriendMessagePreviewPolicy). */
export function previewText(body: string | null | undefined, kind: PreviewKind): string {
  const text = (body ?? "").trim();
  if (text && kind === "text") return text.replace(/\s*\n\s*/g, " ");
  if (kind === "image") return t("friends.chat.preview.image");
  if (kind === "shift_snapshot") return t("friends.chat.preview.sharedShift");
  return t("friends.chat.preview.unsupported");
}
