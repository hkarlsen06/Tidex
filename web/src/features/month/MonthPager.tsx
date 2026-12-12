import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { currentLocale, t, textDirection } from "@/i18n";
import { Button, cn, Sheet } from "@/ui";
import { fade, spring } from "@/ui/motion";
import { currentYearMonth, type MonthStore, sharedMonth, useSharedMonth } from "./store";

const LONG_PRESS_MS = 350;
const SWIPE_PX = 40;
/** Air kept on both sides of the label, so a label that just fits does not touch the chevrons. */
const LABEL_GUTTER_PX = 8;

/**
 * The label slides in from the side the month came from. The leaving label reads the offset at the
 * moment it leaves, through `custom`, so a quick back-and-forth sends it out the right way.
 */
const labelSlide = {
  enter: (offset: number) => ({ opacity: 0, x: offset }),
  center: { opacity: 1, x: 0, transition: { default: spring.page, opacity: fade.in } },
  exit: (offset: number) => ({ opacity: 0, x: -offset, transition: { default: spring.page, opacity: fade.out } }),
};

function sentenceCase(text: string, locale: string) {
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
}

/** The month's name in the Gregorian calendar whatever the locale's own, sentence-cased (CalendarGridHelper.monthName). */
export function monthName(year: number, month: number, style: "long" | "short") {
  const locale = currentLocale();
  const name = new Intl.DateTimeFormat(locale, { month: style, timeZone: "UTC", calendar: "gregory" }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  );
  return sentenceCase(name, locale);
}

/** The month and year as ViewThatFits offers them on iOS: the full month, the short month, then a two-digit year. */
function monthLabels(year: number, month: number) {
  const long = monthName(year, month, "long");
  const short = monthName(year, month, "short");
  const shortYear = String(year % 100).padStart(2, "0");
  return [
    { month: long, year: String(year) },
    { month: short, year: String(year) },
    { month: short, year: shortYear },
  ];
}

/**
 * The index of the first label that fits the button, found by measuring every label in the
 * hidden `meter` at its real font. The last one stays when none fits.
 */
function useFirstFit(button: React.RefObject<HTMLElement | null>, meter: React.RefObject<HTMLElement | null>, key: string) {
  const [index, setIndex] = useState(0);
  useLayoutEffect(() => {
    const box = button.current;
    const labels = meter.current;
    if (!box || !labels) return;
    const choose = () => {
      const widths = [...labels.children].map((label) => label.getBoundingClientRect().width);
      const fit = widths.findIndex((width) => width <= box.clientWidth - LABEL_GUTTER_PX);
      setIndex(fit === -1 ? widths.length - 1 : fit);
    };
    choose();
    const observer = new ResizeObserver(choose);
    observer.observe(box);
    // A web font that loads late changes every width.
    void document.fonts?.ready.then(choose);
    return () => observer.disconnect();
  }, [button, meter, key]);
  return index;
}

/**
 * The month pill from iOS `SharedMonthPicker`: chevrons step a month, the label opens a
 * month and year picker, a long press jumps back to this month, and a horizontal swipe
 * steps like the chevrons. `store` gives a calendar its own month instead of the shared one.
 */
export function MonthPager({
  className,
  store = sharedMonth,
  flat,
}: {
  className?: string;
  store?: MonthStore;
  /** A plain fill for a pill that sits inside another floating bar, so glass doesn't sit on glass. */
  flat?: boolean;
}) {
  const { year, month, direction } = useSharedMonth(store);
  const [pickerOpen, setPickerOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const meter = useRef<HTMLSpanElement>(null);
  const labels = monthLabels(year, month);
  const fit = useFirstFit(button, meter, labels.map((l) => l.month + l.year).join());
  const shown = labels[fit]!;
  // The name is the text on the button, so a short label does not leave speech input guessing; the description keeps the full month.
  const abbreviated = fit > 0;
  const hint = t("common.accessibility.monthPickerHint");
  const press = useRef<{ x: number; y: number; timer: number; handled: boolean } | null>(null);
  useEffect(() => () => window.clearTimeout(press.current?.timer), []);
  const rtl = textDirection() === "rtl";
  const [Back, Forward] = rtl ? [ChevronRight, ChevronLeft] : [ChevronLeft, ChevronRight];
  const offset = (direction === "previous" ? -1 : 1) * (rtl ? -1 : 1) * 24;

  // The picker opens on click, not pointerup: on touch the click that follows a pointerup
  // would land on the freshly opened sheet's backdrop and close it.
  function onPointerDown(event: React.PointerEvent) {
    if (!event.isPrimary || event.button !== 0) return;
    window.clearTimeout(press.current?.timer);
    const timer = window.setTimeout(() => {
      if (press.current) press.current.handled = true;
      store.goToCurrent();
    }, LONG_PRESS_MS);
    press.current = { x: event.clientX, y: event.clientY, timer, handled: false };
  }

  function onPointerUp(event: React.PointerEvent) {
    const start = press.current;
    if (!start) return;
    window.clearTimeout(start.timer);
    const dx = event.clientX - start.x;
    if (!start.handled && Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(event.clientY - start.y)) {
      start.handled = true;
      if (rtl ? dx > 0 : dx < 0) store.goToNext();
      else store.goToPrevious();
    }
  }

  function onPointerCancel() {
    if (press.current) window.clearTimeout(press.current.timer);
  }

  function onClick(event: React.MouseEvent) {
    const handled = event.detail !== 0 && press.current?.handled;
    press.current = null;
    if (!handled) setPickerOpen(true);
  }

  return (
    <div
      className={cn(
        flat ? "bg-surface-2" : "glass-floating",
        "flex h-[50px] max-w-sm items-center rounded-full px-1",
        className,
      )}
    >
      <Button variant="icon" aria-label={t("common.previousMonth")} onClick={() => store.goToPrevious()}>
        <Back className="size-5 text-link" aria-hidden />
      </Button>
      <button
        type="button"
        ref={button}
        className="relative flex h-11 min-w-0 flex-1 touch-pan-y select-none items-center justify-center overflow-hidden rounded-full transition-[opacity,background-color] hover:bg-text/6 focus-visible:-outline-offset-2 active:opacity-60 active:duration-100"
        aria-haspopup="dialog"
        aria-label={`${shown.month} ${shown.year}`}
        aria-description={abbreviated ? `${labels[0]!.month} ${year}. ${hint}` : hint}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={onPointerCancel}
        onClick={onClick}
      >
        <AnimatePresence initial={false} mode="popLayout" custom={offset}>
          <motion.span
            key={`${year}-${month}`}
            className="flex items-baseline gap-1 truncate"
            custom={offset}
            variants={labelSlide}
            initial="enter"
            animate="center"
            exit="exit"
          >
            <MonthYear {...shown} />
          </motion.span>
        </AnimatePresence>
        <span ref={meter} aria-hidden className="pointer-events-none invisible absolute start-0 top-0 flex flex-col items-start">
          {labels.map((label, i) => (
            <span key={i} className="flex w-max items-baseline gap-1 whitespace-nowrap">
              <MonthYear {...label} />
            </span>
          ))}
        </span>
      </button>
      <Button variant="icon" aria-label={t("common.nextMonth")} onClick={() => store.goToNext()}>
        <Forward className="size-5 text-link" aria-hidden />
      </Button>
      <MonthYearPicker open={pickerOpen} onOpenChange={setPickerOpen} year={year} month={month} onChoose={store.goTo} />
    </div>
  );
}

function MonthYear({ month, year }: { month: string; year: string }) {
  return (
    <>
      <span className="truncate font-medium text-body text-text">{month}</span>{" "}
      <span className="text-subheadline tabular-nums text-text-2">{year}</span>
    </>
  );
}

/** The round 50 px control beside the month pill, without a text colour: the + below and Schedule's view toggle. */
export const roundControl =
  "press-control glass-floating grid size-[50px] shrink-0 place-items-center rounded-full hover:bg-surface-2 hover:text-link disabled:cursor-not-allowed";

/** The + beside the month pill on Home and Schedule that opens Add, as in iOS MonthPickerControls. */
export function AddShiftButton({ className }: { className?: string }) {
  return (
    <Link
      to="/add"
      aria-label={t("shifts.empty.addShift")}
      data-testid="month-add-shift"
      className={cn(roundControl, "text-text", className)}
    >
      <Plus className="size-5" strokeWidth={2.5} aria-hidden />
    </Link>
  );
}

/** The month and year sheet. `onChoose` replaces going to the shared month, for a calendar that has its own. */
export function MonthYearPicker({
  open,
  onOpenChange,
  year,
  month,
  onChoose,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  year: number;
  month: number;
  onChoose?: (year: number, month: number) => void;
}) {
  const [shownYear, setShownYear] = useState(year);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setShownYear(year);
  }
  const today = currentYearMonth();
  const minYear = Math.min(year, today.year - 5);
  const maxYear = Math.max(year, today.year + 5);
  const rtl = textDirection() === "rtl";
  const [Back, Forward] = rtl ? [ChevronRight, ChevronLeft] : [ChevronLeft, ChevronRight];
  const choose = (y: number, m: number) => {
    if (onChoose) onChoose(y, m);
    else sharedMonth.goTo(y, m);
    onOpenChange(false);
  };
  const fullName = (m: number) =>
    new Intl.DateTimeFormat(currentLocale(), { month: "long", year: "numeric", timeZone: "UTC" }).format(
      new Date(Date.UTC(shownYear, m - 1, 1)),
    );

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t("common.month")} size="sm">
      <div className="flex flex-col gap-6 pb-2">
        <div className="flex items-center gap-2">
          <Button
            variant="icon"
            className="bg-brand/10 hover:bg-brand/15"
            aria-label={t("common.previousYear")}
            disabled={shownYear <= minYear}
            onClick={() => setShownYear((y) => y - 1)}
          >
            <Back className="size-5 text-link" aria-hidden />
          </Button>
          <p className="min-w-0 flex-1 text-center text-title2 font-semibold tabular-nums text-text" aria-live="polite">
            {shownYear}
          </p>
          <Button
            variant="icon"
            className="bg-brand/10 hover:bg-brand/15"
            aria-label={t("common.nextYear")}
            disabled={shownYear >= maxYear}
            onClick={() => setShownYear((y) => y + 1)}
          >
            <Forward className="size-5 text-link" aria-hidden />
          </Button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => {
            const selected = shownYear === year && m === month;
            const isToday = shownYear === today.year && m === today.month;
            return (
              <button
                key={m}
                type="button"
                aria-label={fullName(m)}
                aria-pressed={selected}
                onClick={() => choose(shownYear, m)}
                className={cn(
                  "pressable min-h-12 rounded-xl px-1.5 py-2 text-callout font-medium text-balance wrap-anywhere",
                  selected ? "bg-brand text-on-brand" : "bg-surface-2 text-text hover:bg-brand/10",
                  isToday && !selected && "ring-2 ring-inset ring-brand",
                )}
              >
                {monthName(shownYear, m, "short")}
              </button>
            );
          })}
        </div>
        <Button
          variant="secondary"
          disabled={year === today.year && month === today.month}
          onClick={() => choose(today.year, today.month)}
        >
          {t("common.thisMonth")}
        </Button>
      </div>
    </Sheet>
  );
}
