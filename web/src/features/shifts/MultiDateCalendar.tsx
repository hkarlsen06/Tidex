import { TriangleAlert } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useMemo, useRef } from "react";
import { formatAmount } from "@/ui/format";
import { t } from "@/i18n";
import { cn } from "@/ui";
import { useGridFocus } from "@/ui/useGridFocus";
import { AutoHeight } from "@/ui/AutoHeight";
import { FittedNumber } from "@/ui/FittedNumber";
import { fade, spring } from "@/ui/motion";
import { formatDate, isoWeekNumber, monthGridDays, weekdayIndex } from "./dates";
import { type Drag, dragSelection, startDrag } from "./dragSelection";
import { formatClock, formatEndClock } from "./format";
import { endTimeText } from "./time";
import { MonthSlide } from "./MonthSlide";
import { WeekdayHeader } from "./WeekdayHeader";

const LONG_PRESS_MS = 300;
const SCROLL_SLOP_PX = 10;

export type MultiDateCalendarProps = {
  year: number;
  /** 1 to 12 */
  month: number;
  /** The chosen days, which stay chosen when the month changes. */
  selected: ReadonlySet<string>;
  /** A tap on a day of this month. */
  onTapDate: (date: string) => void;
  /** Press and drag (a long press on touch) over days of this month; gives the whole new selection. Omit to switch dragging off. */
  onDragSelect?: (selection: Set<string>) => void;
  /** Days drawn as repeats of a pattern: a tinted border and a dot. */
  projected?: ReadonlySet<string>;
  /** Selected or projected days that overlap a saved shift. */
  conflicts?: ReadonlySet<string>;
  /** Hours of a saved shift on a day, shown in muted text. */
  hours?: ReadonlyMap<string, { start: string; end: string }>;
  /** What a chosen day would pay. */
  amounts?: ReadonlyMap<string, number>;
  /** A lighter selection, for events. */
  emphasis?: "standard" | "subtle";
  /** Shows a check on a chosen day that has no amount yet. */
  checkmark?: boolean;
  today?: string;
  label: string;
  className?: string;
};

const dayOf = (date: string) => Number(date.slice(8, 10));

/**
 * The day number at the top trailing corner, and on Mondays the ISO week number at the top leading
 * corner, as the Schedule tiles draw them (CalendarDayCell), so the two never run together.
 */
function DayNumber({ date, className }: { date: string; className?: string }) {
  return (
    <span className="flex w-full items-start justify-between gap-[3px] px-[1px] tabular-nums">
      {weekdayIndex(date) === 1 && (
        <span className="text-[clamp(9px,29cqw,11px)] leading-[13px] text-text-3" data-testid="week-number">
          {isoWeekNumber(date)}
        </span>
      )}
      <span className={cn("ms-auto text-[min(0.8125rem,39cqw)] leading-[1.2]", className)}>{dayOf(date)}</span>
    </span>
  );
}

/** What a day shows under its number. A new one pops in; one already there when the calendar shows stays still. */
function Mark({ id, children }: { id: string | null; children: ReactNode }) {
  return (
    <AnimatePresence initial={false}>
      {id !== null && (
        <motion.span
          key={id}
          className="mt-auto flex w-full min-w-0 flex-col items-center"
          initial={{ opacity: 0, scale: 0.6 }}
          animate={{ opacity: 1, scale: 1, transition: { default: spring.page, opacity: fade.in } }}
        >
          {children}
        </motion.span>
      )}
    </AnimatePresence>
  );
}

/** The calendar behind Add: a Monday-first month where several days can be chosen by tapping or dragging. */
export function MultiDateCalendar({
  year,
  month,
  selected,
  onTapDate,
  onDragSelect,
  projected,
  conflicts,
  hours,
  amounts,
  emphasis = "standard",
  checkmark = true,
  today,
  label,
  className,
}: MultiDateCalendarProps) {
  const days = useMemo(() => monthGridDays(year, month), [year, month]);
  const inMonth = useMemo(() => days.filter((d) => d.inMonth).map((d) => d.date), [days]);
  const focus = useGridFocus(inMonth, {
    columns: 7,
    firstColumn: days.findIndex((day) => day.inMonth),
    preferred: inMonth.find((date) => selected.has(date)) ?? today,
  });
  const grid = useRef<HTMLDivElement>(null);
  const press = useRef<{ date: string; x: number; y: number; touch: boolean; timer?: number } | null>(null);
  const drag = useRef<Drag | null>(null);
  const swallowClick = useRef(false);
  // The drag handlers close over these, so a fresh render never leaves them stale.
  const latest = useRef({ selected, inMonth, onDragSelect });
  latest.current = { selected, inMonth, onDragSelect };

  // A drag on touch must not scroll the page. React's touch handlers are passive, so listen natively.
  useEffect(() => {
    const element = grid.current;
    if (!element) return;
    const block = (event: TouchEvent) => {
      if (drag.current && event.cancelable) event.preventDefault();
    };
    element.addEventListener("touchmove", block, { passive: false });
    // A press or drag ends wherever it is let go, outside the grid too.
    const release = (event: PointerEvent) => {
      if (event.isPrimary) finish();
    };
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    return () => {
      element.removeEventListener("touchmove", block);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      window.clearTimeout(press.current?.timer);
    };
  }, []);

  const dateAt = (x: number, y: number) => {
    const cell = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-date]");
    const date = cell?.dataset.date;
    return date && latest.current.inMonth.includes(date) ? date : null;
  };

  const begin = (date: string) => {
    drag.current = startDrag(date, latest.current.selected);
    swallowClick.current = true;
    navigator.vibrate?.(10);
  };

  const move = (date: string) => {
    if (!drag.current || date === drag.current.hover) return;
    drag.current = { ...drag.current, hover: date };
    latest.current.onDragSelect?.(dragSelection(drag.current, latest.current.inMonth));
  };

  const finish = () => {
    if (press.current?.timer) window.clearTimeout(press.current.timer);
    press.current = null;
    if (drag.current) window.setTimeout(() => (swallowClick.current = false), 0);
    drag.current = null;
  };

  const onPointerDown = (event: ReactPointerEvent) => {
    if (!onDragSelect || !event.isPrimary || event.button !== 0) return;
    window.clearTimeout(press.current?.timer);
    const date = dateAt(event.clientX, event.clientY);
    if (!date) return;
    const touch = event.pointerType !== "mouse";
    press.current = {
      date,
      x: event.clientX,
      y: event.clientY,
      touch,
      timer: touch ? window.setTimeout(() => begin(date), LONG_PRESS_MS) : undefined,
    };
  };

  const onPointerMove = (event: ReactPointerEvent) => {
    const current = press.current;
    if (!current) return;
    if (drag.current) {
      const date = dateAt(event.clientX, event.clientY);
      if (date) move(date);
      return;
    }
    if (current.touch) {
      // Moving before the long press is a scroll.
      if (Math.hypot(event.clientX - current.x, event.clientY - current.y) > SCROLL_SLOP_PX) finish();
      return;
    }
    const date = dateAt(event.clientX, event.clientY);
    if (date && date !== current.date) {
      begin(current.date);
      move(date);
    }
  };

  return (
    <div className={cn("w-full select-none", className)}>
      <WeekdayHeader compact />
      {/* A new month slides in, clipped 4 px outside the grid so focus rings at its edges stay whole,
          and the grid glides between five and six weeks. */}
      <div
        ref={grid}
        role="group"
        aria-label={label}
        className="-mx-1 overflow-x-clip px-1"
        style={{ WebkitTouchCallout: "none" }}
        onKeyDown={focus.onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onContextMenu={(event) => onDragSelect && event.preventDefault()}
      >
        <AutoHeight>
          <MonthSlide month={year * 12 + month} className="grid grid-cols-7 gap-1">
            {days.map(({ date, inMonth: isInMonth }) => {
              if (!isInMonth) {
                return (
                  <span key={date} aria-hidden className="@container flex min-h-14 min-w-0 flex-col items-center px-[2px] pt-1 text-footnote text-text-3">
                    <DayNumber date={date} />
                  </span>
                );
              }
              const isSelected = selected.has(date);
              const isProjected = !isSelected && (projected?.has(date) ?? false);
              const conflict = (isSelected || isProjected) && (conflicts?.has(date) ?? false);
              const amount = isSelected ? amounts?.get(date) : undefined;
              const shift = hours?.get(date);
              const subtle = emphasis === "subtle";
              const mark = amount !== undefined ? "amount" : isSelected && checkmark ? "check" : isProjected ? "repeat" : null;
              return (
                <button
                  key={date}
                  type="button"
                  data-date={date}
                  {...focus.item(date)}
                  aria-pressed={isSelected}
                  aria-current={date === today ? "date" : undefined}
                  aria-label={[
                    formatDate(date, { weekday: "long", day: "numeric", month: "long" }),
                    date === today ? t("common.today") : null,
                    shift ? `${t("shifts.accessibility.existingShift")}, ${formatClock(shift.start)}-${formatEndClock(shift.end)}` : null,
                    isProjected ? t("common.accessibility.repeatDay") : null,
                    conflict ? t("shifts.accessibility.conflict") : null,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                  onClick={() => {
                    if (swallowClick.current) return;
                    onTapDate(date);
                  }}
                  // The tile is a layer of its own, so its fill and border fade while the day sinks on a press.
                  className={cn(
                    "pressable group @container relative isolate flex min-h-14 min-w-0 touch-manipulation flex-col items-center rounded-sm px-[2px] pt-1 pb-1 text-footnote focus-visible:outline-offset-1",
                    isSelected ? (conflict ? "text-warning" : "text-text") : isProjected ? (conflict ? "text-warning" : "text-link") : "text-text",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "absolute inset-0 -z-10 rounded-sm border-2 transition-colors forced-colors:border",
                      isSelected
                        ? conflict
                          ? "border-warning bg-warning/15"
                          : subtle
                            ? "border-brand/60 bg-brand/10"
                            : "border-brand bg-brand/15"
                        : isProjected
                          ? conflict
                            ? "border-warning bg-warning/15"
                            : "border-brand bg-brand/15"
                          : date === today
                            ? "border-brand bg-surface"
                            : "border-transparent bg-surface group-hover:bg-surface-2",
                    )}
                  />
                  <DayNumber date={date} className={cn("font-medium tabular", date === today && "text-link")} />
                  <Mark id={mark}>
                    {mark === "amount" ? (
                      <FittedNumber className={cn("tabular text-[0.6875rem] leading-tight font-semibold", conflict ? "text-warning" : "text-link")}>
                        {formatAmount(amount!)}
                      </FittedNumber>
                    ) : mark === "check" ? (
                      <span aria-hidden className={cn("text-footnote font-bold", conflict ? "text-warning" : "text-link")}>
                        ✓
                      </span>
                    ) : (
                      <span aria-hidden className={cn("mb-1 size-1.5 rounded-full", conflict ? "bg-warning" : "bg-brand")} />
                    )}
                  </Mark>
                  {mark === null && shift && (
                    <span className="mt-auto flex flex-col text-[min(0.75rem,34cqw)] leading-[1.1] tabular text-text-2" dir="ltr">
                      <span>{shift.start}</span>
                      <span>{endTimeText(shift.end)}</span>
                    </span>
                  )}
                  {conflict && (
                    <TriangleAlert aria-hidden className="absolute start-1/2 top-[45%] size-3 -translate-x-1/2 text-warning rtl:translate-x-1/2" />
                  )}
                </button>
              );
            })}
          </MonthSlide>
        </AutoHeight>
      </div>
    </div>
  );
}


