import { AlertTriangle, CirclePlus, CircleUserRound, Crosshair, User, Users } from "lucide-react";
import { useEffect, useRef } from "react";
import { currentLocale, t } from "@/i18n";
import { formatDate, type GridDay, isoWeekNumber, weekdayIndex } from "@/features/shifts/dates";
import { formatClock } from "@/features/shifts/format";
import { MonthSlide } from "@/features/shifts/MonthSlide";
import { cn, formatAmount, formatMoney, parseJobColor } from "@/ui";
import { AutoHeight } from "@/ui/AutoHeight";
import { emWidth, legibleJobColor } from "./cellColors";
import "./cell.css";
import type { CopyPreview, PreviewDay } from "./copyPreview";
import type { Interaction } from "./interaction";
import type { DaySummary } from "./model";
import type { CellMode } from "./prefs";

const LONG_PRESS_MS = 380;
const MOVE_TOLERANCE_PX = 10;

const weekdayNames = (style: "short" | "narrow") => {
  const format = new Intl.DateTimeFormat(currentLocale(), { weekday: style, timeZone: "UTC" });
  return Array.from({ length: 7 }, (_, i) => format.format(new Date(Date.UTC(2024, 0, 1 + i))));
};

const cellDate = (element: Element | null) => element?.closest<HTMLElement>("[data-date]")?.dataset.date ?? null;

function cellLabel(date: string, summary: DaySummary | undefined, today: boolean): string {
  const parts = [formatDate(date, { weekday: "long", day: "numeric", month: "long" })];
  if (today) parts.push(t("common.today"));
  if (summary && summary.shiftCount > 0) {
    parts.push(t("common.shiftCount", summary.shiftCount));
    for (const { start, end, nextDay } of summary.times) {
      const range = t("calendar.accessibility.timeRange", formatClock(start), formatClock(end));
      parts.push(nextDay ? `${range}, ${t("calendar.accessibility.endsNextDay")}` : range);
    }
    const money = (amounts: DaySummary["net"]) => amounts.map((n) => formatMoney(n.amount, n.currency)).join(", ");
    if (summary.net.length > 0) {
      parts.push(summary.taxEnabled ? t("calendar.accessibility.earningsAfterBeforeTax", money(summary.net), money(summary.gross)) : money(summary.gross));
    }
    if (summary.workplaces.length > 0) parts.push(t("shifts.accessibility.workplace", summary.workplaces.join(", ")));
    if (summary.hasExcluded) parts.push(t("shifts.excludedFromTotal"));
    if (summary.hasConflict) parts.push(t("shifts.accessibility.conflict"));
  }
  if (summary && summary.eventCount > 0) parts.push(t("calendar.accessibility.eventCount", summary.eventCount));
  return parts.filter(Boolean).join(", ");
}

/** Superimposing on a friend's calendar: both work at once, only you, or only the friend (whose cell content stays hidden). */
export type CellMarker = "both" | "you" | "friend";

type Props = {
  days: GridDay[];
  summaries: ReadonlyMap<string, DaySummary>;
  today: string;
  mode: CellMode;
  /** Job colours for the cell text when the workplace setting is on and there are several jobs; else null. */
  jobColors?: ReadonlyMap<string, Colors> | null;
  interaction: Interaction;
  preview: CopyPreview;
  /** Whether a date can join a selection (it has a shift). */
  selectable: (date: string) => boolean;
  onDay: (date: string, modifier: boolean) => void;
  /** A press-and-drag on touch began or moved: the dates swept so far, in order. */
  onSweep: (dates: string[]) => void;
  /** Who works on each date while superimposing. */
  markers?: ReadonlyMap<string, CellMarker>;
  /** Replaces the cell's spoken label. */
  labelOf?: (date: string, today: boolean) => string;
  /** Dates of shifts just added, drawn in the success green for a few seconds (ScheduleCalendarView.isNewlyAdded). */
  highlighted?: ReadonlySet<string>;
  /** Success green for shifts just added, purple for the dates a push named (the deep-link highlight on iOS). */
  highlightTone?: "success" | "purple";
};

/** The Monday-first month grid. Cells show the day's hours or pay; touch drag-selects. */
export function CalendarGrid({ days, summaries, today, mode, jobColors, interaction, preview, selectable, onDay, onSweep, markers, labelOf, highlighted, highlightTone = "success" }: Props) {
  const grid = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number; timer: number; sweeping: boolean; swept: string[] } | null>(null);
  const suppressClick = useRef(false);
  const names = weekdayNames("short");
  const selected = interaction.kind === "selecting" ? interaction.dates : [];
  const targets = interaction.kind === "copying" ? interaction.targets : [];
  const sourceDate = interaction.kind === "copying" || interaction.kind === "moving" ? interaction.source.shift.shift_date : null;

  // A sweep must not scroll the page; React's touch handlers are passive, so listen directly.
  useEffect(() => {
    const element = grid.current;
    if (!element) return;
    const block = (event: TouchEvent) => {
      if (press.current?.sweeping) event.preventDefault();
    };
    element.addEventListener("touchmove", block, { passive: false });
    return () => element.removeEventListener("touchmove", block);
  }, []);
  useEffect(() => () => window.clearTimeout(press.current?.timer), []);

  const picking = interaction.kind === "copying" || interaction.kind === "moving";
  const first = days.find((day) => day.inMonth)?.date ?? "";
  const monthIndex = Number(first.slice(0, 4)) * 12 + Number(first.slice(5, 7));

  function onPointerDown(event: React.PointerEvent) {
    if (event.pointerType === "mouse" || !event.isPrimary || picking) return;
    window.clearTimeout(press.current?.timer);
    const date = cellDate(event.target as Element);
    if (!date || !selectable(date)) return;
    const state = { x: event.clientX, y: event.clientY, timer: 0, sweeping: false, swept: [date] };
    state.timer = window.setTimeout(() => {
      state.sweeping = true;
      onSweep(state.swept);
    }, LONG_PRESS_MS);
    press.current = state;
  }

  function onPointerMove(event: React.PointerEvent) {
    const state = press.current;
    if (!state) return;
    if (!state.sweeping) {
      if (Math.hypot(event.clientX - state.x, event.clientY - state.y) > MOVE_TOLERANCE_PX) {
        window.clearTimeout(state.timer);
        press.current = null;
      }
      return;
    }
    const date = cellDate(document.elementFromPoint(event.clientX, event.clientY));
    if (date && selectable(date) && !state.swept.includes(date)) {
      state.swept = [...state.swept, date];
      onSweep(state.swept);
    }
  }

  function endPress(event: React.PointerEvent) {
    const state = press.current;
    if (!state) return;
    window.clearTimeout(state.timer);
    if (state.sweeping) {
      event.stopPropagation(); // a sweep's drag is not a month swipe
      suppressClick.current = true;
      window.setTimeout(() => (suppressClick.current = false), 0);
    }
    press.current = null;
  }

  return (
    <div className="select-none max-md:-mx-2" data-testid="calendar">
      <div className="grid grid-cols-7 gap-1 pb-1 text-center text-caption font-medium text-text-3" aria-hidden>
        {names.map((name) => (
          <span key={name}>{name}</span>
        ))}
      </div>
      {/* A new month slides in, clipped 4 px outside the grid so focus rings at its edges stay whole,
          and the grid glides between five and six weeks. */}
      <div
        ref={grid}
        role="group"
        aria-label={t("tabs.shifts")}
        className="-mx-1 overflow-x-clip px-1"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPress}
        onPointerCancel={endPress}
        onContextMenu={(event) => press.current?.sweeping && event.preventDefault()}
      >
        <AutoHeight>
          <MonthSlide month={monthIndex} className="grid grid-cols-7 gap-1">
            {days.map(({ date, inMonth }) => {
              const summary = summaries.get(date);
              const isToday = date === today;
              const isSelected = selected.includes(date);
              const isTarget = targets.includes(date);
              const previewed = preview.byDate.get(date);
              const conflict = isTarget ? (previewed?.conflict ?? false) : (summary?.hasConflict ?? false);
              const isSource = date === sourceDate;
              const marker = markers?.get(date);
              const isNew = !!summary && summary.shiftCount > 0 && !!highlighted?.has(date);
              const picked = isSelected || isTarget;
              const warned = conflict && !isNew;
              // iOS picks one style in this order: highlight, selected, conflict, today.
              const showBadge = isToday && !isNew && (picked || !conflict);
              const tile = isNew
                ? highlightTone === "purple" ? "bg-purple/20" : "bg-success/20"
                : picked ? (isToday ? "bg-brand/20" : "bg-surface")
                : warned ? "bg-warning/15 group-hover:bg-warning/20"
                : isToday ? "bg-brand/20 group-hover:bg-brand/25"
                : "bg-surface group-hover:bg-surface-2";
              const outline = isNew ? (highlightTone === "purple" ? "border-[2.5px] border-purple" : "border-[2.5px] border-success") : picked ? cn("border-2", conflict ? "border-warning" : "border-brand") : isSource ? "border-2 border-dashed border-brand" : null;
              const week = weekdayIndex(date) === 1 ? isoWeekNumber(date) : null;
              // What the week number (11 px digits) and the 10 px marker take, which .cal-day shrinks around.
              const lead = (week === null ? 0 : String(week).length * 6.8) + (marker ? (week === null ? 10 : 11) : 0);
              return (
                <button
                  key={date}
                  type="button"
                  data-date={date}
                  data-selected={picked || undefined}
                  data-conflict={conflict || undefined}
                  data-new={isNew || undefined}
                  aria-current={isToday ? "date" : undefined}
                  aria-pressed={interaction.kind === "selecting" || interaction.kind === "copying" ? picked : undefined}
                  aria-label={cellName(labelOf ? labelOf(date, isToday) : cellLabel(date, summary, isToday), week, printedText(Number(date.slice(8)), week, summary, mode, isTarget ? previewed : undefined, marker === "friend"))}
                  // Days of the neighbouring months are left to the pointer, as VoiceOver on iOS skips them.
                  aria-hidden={inMonth ? undefined : true}
                  tabIndex={inMonth ? undefined : -1}
                  onClick={(event) => {
                    if (suppressClick.current) return;
                    onDay(date, event.metaKey || event.ctrlKey || event.shiftKey);
                  }}
                  className="cal-cell pressable group relative isolate flex min-w-0 touch-manipulation flex-col overflow-hidden rounded-sm focus-visible:outline-2 focus-visible:outline-offset-1"
                >
                  {/* Days outside the month fade as on iOS, but only the tile does: faded text can't reach 4.5:1. */}
                  <span aria-hidden className={cn("absolute inset-0 -z-10 rounded-sm transition-colors forced-colors:border", tile, !inMonth && "opacity-40")} />
                  <span className="mt-px flex h-[17px] shrink-0 items-start justify-between" style={{ "--lead": `${lead}px` } as React.CSSProperties}>
                    <Leading week={week} marker={marker} tinted={isNew || warned || isToday} />{" "}
                    <span
                      style={{ "--digits": String(Number(date.slice(8))).length } as React.CSSProperties}
                      className={cn(
                        "cal-day relative isolate ms-auto me-0.5 whitespace-nowrap font-medium leading-[17px] tabular-nums",
                        showBadge
                          ? "text-on-brand forced-colors:text-[Canvas] forced-colors:before:bg-[CanvasText] before:absolute before:-inset-y-px before:-start-[3px] before:-end-0.5 before:-z-10 before:rounded-es-sm before:rounded-se-sm before:bg-brand"
                          : picked && conflict
                            ? "text-warning"
                            : inMonth ? "text-text" : "text-text-2",
                      )}
                    >
                      {Number(date.slice(8))}
                    </span>
                  </span>
                  {" "}
                  <span
                    // A conflict's triangle takes the bottom corner, so the times shrink to fit above it.
                    style={conflict && !isNew ? ({ "--bottom": "11px" } as React.CSSProperties) : undefined}
                    className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden px-1 pb-[var(--bottom,0px)] [direction:ltr]"
                  >
                    {marker === "friend" ? (
                      <HiddenMetrics />
                    ) : (
                      <CellContent summary={summary} mode={mode} target={isTarget ? previewed : undefined} conflict={conflict} faded={!inMonth} colors={inMonth && !picked && !isNew ? (jobColors ?? null) : null} />
                    )}
                  </span>
                  {/* Always there, so a selection's ring fades in and out instead of popping. */}
                  <span aria-hidden className={cn("pointer-events-none absolute inset-0 rounded-sm transition-colors", outline ?? "border-2 border-transparent")} />
                  {isNew && highlightTone === "success" && <CirclePlus className="absolute end-0.5 bottom-0.5 hidden size-2.5 text-text contrast-more:block" aria-hidden />}
                  {isNew && highlightTone === "purple" && <Crosshair className="absolute end-0.5 bottom-0.5 hidden size-2.5 text-text contrast-more:block" aria-hidden />}
                  {conflict && !isNew && <AlertTriangle className="absolute end-0.5 bottom-0.5 size-2.5 text-text" aria-hidden />}
                  {summary && summary.eventCount > 0 && (
                    <span aria-hidden className="absolute inset-x-3 bottom-0 flex h-0.5 gap-[3px]" data-testid="event-bar">
                      {Array.from({ length: Math.min(summary.eventCount, 3) }, (_, i) => (
                        <span key={i} className="flex-1 rounded-full bg-brand forced-colors:bg-[CanvasText]" />
                      ))}
                    </span>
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

/**
 * The ISO week number on Mondays and the superimposing marker, side by side at the top leading
 * corner. The day number shrinks to leave them room, as on iOS.
 */
function Leading({ week, marker, tinted }: { week: number | null; marker: CellMarker | undefined; tinted: boolean }) {
  if (week === null && !marker) return null;
  return (
    <span className="flex shrink-0 items-start gap-px ps-[3px]">
      {week !== null && (
        <span className={cn("text-[11px] leading-[13px] tabular-nums", tinted ? "text-text-2" : "text-text-3")} data-testid="week-number">
          {week}
        </span>
      )}
      {marker && <Marker kind={marker} />}
    </span>
  );
}

function Marker({ kind }: { kind: CellMarker }) {
  const className = "mt-px size-2.5";
  if (kind === "both") return <Users className={cn(className, "text-link")} aria-hidden data-marker="both" />;
  if (kind === "you") return <User className={cn(className, "text-text")} aria-hidden data-marker="you" />;
  return <CircleUserRound className={cn(className, "text-purple")} aria-hidden data-marker="friend" />;
}

/** The friend's times and pay, replaced by bars while their shifts are laid over yours. */
function HiddenMetrics() {
  return (
    <span className="flex animate-fade-in flex-col items-center gap-1.5" aria-hidden>
      <span className="cal-hidden-bar w-[max(12px,58cqw)] rounded-xxs bg-text-3/35" />
      <span className="cal-hidden-bar w-[max(10px,45cqw)] rounded-xxs bg-text-3/25" />
    </span>
  );
}

const sum = (amounts: readonly { amount: number }[]) => amounts.reduce((total, a) => total + a.amount, 0);

/** The pay a cell prints in Earnings: every currency added together, as iOS does, with the before-tax line only when it differs. */
function printedPay(summary: DaySummary) {
  const net = sum(summary.net);
  const gross = sum(summary.gross);
  return { net: formatAmount(net), gross: summary.taxEnabled && gross !== net ? formatAmount(gross) : null };
}

/** What the cell prints, in reading order, as one string: the week number, the day, then its times or pay. */
function printedText(day: number, week: number | null, summary: DaySummary | undefined, mode: CellMode, target: PreviewDay | undefined, hidden: boolean): string {
  const lines: string[] = [];
  if (hidden) {
    // The friend's times stay behind placeholder bars.
  } else if (target) lines.push(formatAmount(target.net));
  else if (summary && summary.shiftCount > 0) {
    if (mode === "money") {
      if (summary.net.length === 0) lines.push("\u2013");
      else {
        const { net, gross } = printedPay(summary);
        lines.push(net, ...(gross ? [gross] : []));
      }
    } else lines.push(formatClock(summary.opens!), formatClock(summary.closes!) + (summary.closesNextDay ? "+1" : ""));
  }
  return [week, day, ...lines].filter((part) => part !== null).join(" ");
}

/**
 * The cell's spoken name, which has to hold the text the cell prints, in order, for speech input
 * (WCAG 2.5.3). The label spells the date, times and pay out, so the printed text follows it only
 * where the label doesn't already hold it, with the week number named.
 */
function cellName(label: string, week: number | null, printed: string): string {
  const parts = [label];
  if (week !== null) parts.push(t("stats.accessibility.week", week));
  const name = parts.join(", ");
  return name.includes(printed) ? name : `${name}, ${printed}`;
}

type Colors = { light: string; dark: string };

/** One line of a cell's text, sized to fill the tile (.cal-metric). A job colour has a light and a dark form. */
function Metric({ lines, text, tone, job, small = false, children }: { lines: 1 | 2; text: string; tone: string; job?: Colors; small?: boolean; children?: React.ReactNode }) {
  return (
    <span
      className={cn(
        "cal-metric block max-w-full whitespace-nowrap text-center tabular-nums",
        small ? "font-normal" : "font-semibold",
        job ? "text-(--job-light) dark:text-(--job-dark)" : tone,
      )}
      style={{ "--lines": lines, "--em": emWidth(text), ...(small && { "--scale": 0.8 }), ...(job && { "--job-light": job.light, "--job-dark": job.dark }) } as React.CSSProperties}
    >
      {children ?? text}
    </span>
  );
}

function CellContent({
  summary,
  mode,
  target,
  conflict,
  faded,
  colors,
}: {
  summary: DaySummary | undefined;
  mode: CellMode;
  target: PreviewDay | undefined;
  conflict: boolean;
  /** A day outside the month: its text turns muted instead of fading, which keeps it at 4.5:1. */
  faded: boolean;
  colors: ReadonlyMap<string, Colors> | null;
}) {
  const muted = (tone: string) => (faded ? "text-text-3" : tone);
  if (target) return <Metric lines={1} text={formatAmount(target.net)} tone={muted(conflict ? "text-warning" : "text-link")} />;
  if (!summary || summary.shiftCount === 0) return null;
  const colorOf = (jobId: string | null) => (colors && jobId ? colors.get(jobId) : undefined);
  const start = colorOf(summary.openJobId);
  const end = colorOf(summary.closeJobId) ?? start;
  if (mode === "money") {
    if (summary.net.length === 0) return <Metric lines={1} text="–" tone="text-text-3" />;
    // The cell adds every currency together, as iOS does; the header and list keep them apart.
    const { net, gross } = printedPay(summary);
    return (
      <span className="flex flex-col items-center [&>:not(:first-child)]:-mt-[3px]">
        <Metric lines={gross ? 2 : 1} text={net} tone={muted("text-text")} job={start} />{" "}
        {gross && <Metric lines={2} text={gross} tone="text-text-3" job={start} small />}
      </span>
    );
  }
  const closes = formatClock(summary.closes!);
  return (
    <span className="flex flex-col items-center [&>:not(:first-child)]:-mt-[3px]">
      <Metric lines={2} text={formatClock(summary.opens!)} tone={muted("text-text")} job={start} />{" "}
      <Metric lines={2} text={closes + (summary.closesNextDay ? "+1" : "")} tone={muted("text-text")} job={end}>
        {closes}
        {summary.closesNextDay && <sup aria-hidden className="text-[0.6em]">+1</sup>}
      </Metric>
    </span>
  );
}

/** The workplace colours of each active job, in the light and dark form that stays legible on the tiles, or null when the calendar text stays monochrome. */
export function workplaceColors(jobs: readonly { id: string; color?: string | null }[], style: string | null | undefined): ReadonlyMap<string, Colors> | null {
  if (style === "monochrome" || jobs.length < 2) return null;
  return new Map(jobs.flatMap((job) => {
    const hex = parseJobColor(job.color);
    return hex ? [[job.id, { light: legibleJobColor(hex, "light"), dark: legibleJobColor(hex, "dark") }] as const] : [];
  }));
}
