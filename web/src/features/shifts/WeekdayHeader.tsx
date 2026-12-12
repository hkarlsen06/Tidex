import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { currentLocale, t } from "@/i18n";
import { cn } from "@/ui/cn";

export const WEEKDAY_KEYS = [
  "calendar.weekday.monday",
  "calendar.weekday.tuesday",
  "calendar.weekday.wednesday",
  "calendar.weekday.thursday",
  "calendar.weekday.friday",
  "calendar.weekday.saturday",
  "calendar.weekday.sunday",
] as const;

/** Use one abbreviation style across the week, even when only one day needs more space. */
export function WeekdayHeader({ compact = false }: { compact?: boolean }) {
  const row = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  const locale = currentLocale();
  const names = useMemo(() => {
    const short = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
    const single = new Intl.DateTimeFormat(locale, { weekday: "narrow", timeZone: "UTC" });
    return WEEKDAY_KEYS.map((key, i) => {
      const day = new Date(Date.UTC(2024, 0, 1 + i));
      return { key, label: compact ? t(key) : short.format(day), narrow: single.format(day) };
    });
  }, [compact, locale]);

  useLayoutEffect(() => {
    const header = row.current;
    if (!header) return;
    const fit = () => setNarrow([...header.children].some((cell) => cell.firstElementChild!.scrollWidth > cell.clientWidth));
    fit();
    const resize = new ResizeObserver(fit);
    resize.observe(header);
    for (const cell of header.children) resize.observe(cell.firstElementChild!);
    return () => resize.disconnect();
  }, [names]);

  return (
    <div ref={row} aria-hidden className={cn("mb-1 grid grid-cols-7 gap-1 text-center text-caption text-text-3", compact ? "font-semibold" : "font-medium")}>
      {names.map((name) => (
        <span key={name.key} className="relative min-w-0 overflow-clip whitespace-nowrap">
          <span className={cn("inline-block w-max", narrow && "invisible absolute")}>{name.label}</span>
          {narrow && name.narrow}
        </span>
      ))}
    </div>
  );
}
