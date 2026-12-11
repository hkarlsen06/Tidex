import { ChevronLeft, ChevronRight } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useRef } from "react";
import { currentYearMonth, sharedMonth, useSharedMonth } from "@/features/month/store";
import { t, textDirection } from "@/i18n";
import { Button, cn } from "@/ui";
import { fade, spring } from "@/ui/motion";
import { type StatsPeriod, statsPrefs } from "./prefs";

const PILL = "glass-floating isolate flex h-[50px] items-center rounded-full";

/** Month or year for Stats: both choices stay visible and the selected one is filled. */
export function PeriodPicker({ period }: { period: StatsPeriod }) {
  const options: { value: StatsPeriod; label: string }[] = [
    { value: "month", label: t("common.month") },
    { value: "year", label: t("common.year") },
  ];
  function onKeyDown(event: React.KeyboardEvent) {
    const keys = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const next = period === "month" ? "year" : "month";
    statsPrefs.setPeriod(next);
    (event.currentTarget as HTMLElement).querySelector<HTMLElement>(`[data-value="${next}"]`)?.focus();
  }
  return (
    <div role="radiogroup" aria-label={t("stats.period.label")} onKeyDown={onKeyDown} className={cn(PILL, "shrink-0 gap-0 p-1")} data-testid="stats-period">
      {options.map((option) => {
        const selected = period === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            data-value={option.value}
            tabIndex={selected ? 0 : -1}
            onClick={() => statsPrefs.setPeriod(option.value)}
            className={cn(
              "relative h-full min-w-11 rounded-full px-3.5 text-subheadline font-semibold whitespace-nowrap transition-[scale,color,background-color] duration-200 ease-spring active:scale-[0.97] active:duration-100 active:ease-out motion-reduce:active:scale-100",
              selected ? "text-link" : "text-text-2 hover:bg-text/6 hover:text-text",
            )}
          >
            {selected && (
              <motion.span
                layoutId="stats-period-selection"
                className="absolute inset-0 -z-10 rounded-full bg-brand/12"
                transition={spring.page}
              />
            )}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

const slide = {
  enter: (offset: number) => ({ opacity: 0, x: offset }),
  center: { opacity: 1, x: 0, transition: { x: spring.page, opacity: fade.in } },
  exit: (offset: number) => ({ opacity: 0, x: -offset, transition: { x: spring.page, opacity: fade.out } }),
};

const LONG_PRESS_MS = 350;
const SWIPE_PX = 30;

/** The year, shown where the month picker is while Stats shows a year. Changing year keeps the month. */
export function YearPicker({ className }: { className?: string }) {
  const { year, month, direction } = useSharedMonth();
  const press = useRef<{ x: number; y: number; timer: number; handled: boolean } | null>(null);
  const rtl = textDirection() === "rtl";
  const [Back, Forward] = rtl ? [ChevronRight, ChevronLeft] : [ChevronLeft, ChevronRight];
  // The year slides in from the side it came from, as the month does in MonthPager.
  const offset = (direction === "previous" ? -1 : 1) * (rtl ? -1 : 1) * 24;
  const currentYear = currentYearMonth().year;
  const goTo = (target: number) => sharedMonth.goTo(target, month);

  function onPointerDown(event: React.PointerEvent) {
    const timer = window.setTimeout(() => {
      if (!press.current) return;
      press.current.handled = true;
      if (year !== currentYear) goTo(currentYear);
    }, LONG_PRESS_MS);
    press.current = { x: event.clientX, y: event.clientY, timer, handled: false };
  }
  function onPointerUp(event: React.PointerEvent) {
    const start = press.current;
    if (!start) return;
    window.clearTimeout(start.timer);
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.handled && Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(dy)) {
      start.handled = true;
      goTo(rtl ? (dx > 0 ? year + 1 : year - 1) : dx > 0 ? year - 1 : year + 1);
    }
  }
  function onKeyDown(event: React.KeyboardEvent) {
    const step = { ArrowUp: 1, ArrowRight: 1, PageUp: 1, ArrowDown: -1, ArrowLeft: -1, PageDown: -1 }[event.key];
    if (step !== undefined) goTo(year + step);
    else if (event.key === "Home") goTo(currentYear);
    else return;
    event.preventDefault();
  }

  return (
    <div className={cn(PILL, "w-full max-w-sm px-1", className)} data-testid="stats-year-picker">
      <Button variant="icon" aria-label={t("common.previousYear")} onClick={() => goTo(year - 1)}>
        <Back className="size-5 text-link" aria-hidden />
      </Button>
      <div
        role="spinbutton"
        tabIndex={0}
        aria-label={t("common.year")}
        aria-valuenow={year}
        aria-valuetext={String(year)}
        aria-description={t("web.stats.yearPicker.hint")}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => press.current && window.clearTimeout(press.current.timer)}
        onPointerLeave={() => press.current && window.clearTimeout(press.current.timer)}
        className="relative flex h-full min-w-0 flex-1 touch-pan-y items-center justify-center overflow-hidden rounded-full text-body font-medium tabular-nums text-text select-none"
      >
        {/* `custom` hands the leaving year the latest direction, so a reversal sends it the right way. */}
        <AnimatePresence initial={false} mode="popLayout" custom={offset}>
          <motion.span key={year} custom={offset} variants={slide} initial="enter" animate="center" exit="exit">
            {year}
          </motion.span>
        </AnimatePresence>
      </div>
      <Button variant="icon" aria-label={t("common.nextYear")} onClick={() => goTo(year + 1)}>
        <Forward className="size-5 text-link" aria-hidden />
      </Button>
    </div>
  );
}
