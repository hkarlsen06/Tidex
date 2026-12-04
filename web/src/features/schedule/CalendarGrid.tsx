import { AlertTriangle, CircleUserRound, User, Users } from "lucide-react";
import { useEffect, useRef } from "react";
import { currentLocale, t } from "@/i18n";
import { formatDate, type GridDay } from "@/features/shifts/dates";
import { formatClock } from "@/features/shifts/format";
import { cn, formatAmount, formatMoney } from "@/ui";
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
    if (summary.opens && summary.closes) parts.push(t("calendar.accessibility.timeRange", formatClock(summary.opens), formatClock(summary.closes)));
    if (summary.net.length > 0) parts.push(summary.net.map((n) => formatMoney(n.amount, n.currency)).join(", "));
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
};

/** The Monday-first month grid. Cells show the day's hours or pay; touch drag-selects. */
export function CalendarGrid({ days, summaries, today, mode, interaction, preview, selectable, onDay, onSweep, markers, labelOf }: Props) {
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

  function onPointerDown(event: React.PointerEvent) {
    if (event.pointerType === "mouse" || picking) return;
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

  function endPress() {
    const state = press.current;
    if (!state) return;
    window.clearTimeout(state.timer);
    if (state.sweeping) {
      suppressClick.current = true;
      window.setTimeout(() => (suppressClick.current = false), 0);
    }
    press.current = null;
  }

  return (
    <div className="select-none" data-testid="calendar">
      <div className="grid grid-cols-7 pb-1 text-center text-caption font-medium text-text-3" aria-hidden>
        {names.map((name) => (
          <span key={name}>{name}</span>
        ))}
      </div>
      <div
        ref={grid}
        role="group"
        aria-label={t("tabs.shifts")}
        className="grid grid-cols-7 gap-0.5"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPress}
        onPointerCancel={endPress}
        onContextMenu={(event) => press.current?.sweeping && event.preventDefault()}
      >
        {days.map(({ date, inMonth }) => {
          const summary = summaries.get(date);
          const isToday = date === today;
          const isSelected = selected.includes(date);
          const isTarget = targets.includes(date);
          const previewed = preview.byDate.get(date);
          const conflict = isTarget ? (previewed?.conflict ?? false) : (summary?.hasConflict ?? false);
          const isSource = date === sourceDate;
          const marker = markers?.get(date);
          return (
            <button
              key={date}
              type="button"
              data-date={date}
              data-selected={isSelected || isTarget || undefined}
              data-conflict={conflict || undefined}
              aria-pressed={interaction.kind === "selecting" || interaction.kind === "copying" ? isSelected || isTarget : undefined}
              aria-label={labelOf ? labelOf(date, isToday) : cellLabel(date, summary, isToday)}
              onClick={(event) => {
                if (suppressClick.current) return;
                onDay(date, event.metaKey || event.ctrlKey || event.shiftKey);
              }}
              className={cn(
                "relative flex min-h-14 min-w-0 touch-manipulation flex-col items-center gap-0.5 rounded-lg border-2 border-transparent px-0.5 pt-1 pb-1 transition-colors md:min-h-16",
                "hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-1",
                !inMonth && "opacity-45",
                conflict && "bg-warning/15",
                isToday && !conflict && "bg-brand/10",
                (isSelected || isTarget) && (conflict ? "border-warning bg-surface" : "border-brand bg-surface"),
                isSource && "border-dashed border-brand/60",
              )}
            >
              <span className={cn("grid size-6 place-items-center rounded-full text-callout tabular-nums text-text", isToday && "bg-brand font-semibold text-on-brand")}>
                {Number(date.slice(8))}
              </span>
              {marker === "friend" ? <HiddenMetrics /> : <CellContent summary={summary} mode={mode} target={isTarget ? previewed : undefined} conflict={conflict} />}
              {marker && <Marker kind={marker} />}
              {conflict && !isTarget && <AlertTriangle className="absolute end-0.5 top-0.5 size-3 text-warning" aria-hidden />}
              {summary && summary.eventCount > 0 && <span aria-hidden className="absolute bottom-0.5 size-1 rounded-full bg-text-3" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Marker({ kind }: { kind: CellMarker }) {
  const className = "absolute start-0.5 top-0.5 size-3";
  if (kind === "both") return <Users className={cn(className, "text-link")} aria-hidden data-marker="both" />;
  if (kind === "you") return <User className={cn(className, "text-text")} aria-hidden data-marker="you" />;
  return <CircleUserRound className={cn(className, "text-purple")} aria-hidden data-marker="friend" />;
}

/** The friend's times and pay, replaced by bars while their shifts are laid over yours. */
function HiddenMetrics() {
  return (
    <span className="mt-0.5 flex w-3/5 flex-col items-center gap-1" aria-hidden>
      <span className="h-1 w-full rounded-full bg-text-3/40" />
      <span className="h-1 w-3/4 rounded-full bg-text-3/30" />
    </span>
  );
}

function CellContent({ summary, mode, target, conflict }: { summary: DaySummary | undefined; mode: CellMode; target: PreviewDay | undefined; conflict: boolean }) {
  const line = "max-w-full truncate text-[10px] leading-[1.15] tabular-nums";
  if (target) {
    return <span className={cn(line, "font-semibold", conflict ? "text-warning" : "text-link")}>{formatAmount(target.net)}</span>;
  }
  if (!summary || summary.shiftCount === 0) return null;
  if (mode === "money") {
    const first = summary.net[0];
    return first ? <span className={cn(line, "font-semibold text-text")}>{formatAmount(first.amount)}</span> : <span className={cn(line, "text-text-3")}>–</span>;
  }
  return (
    <span className="flex flex-col items-center">
      <span className={cn(line, "text-text")}>{formatClock(summary.opens!)}</span>
      <span className={cn(line, "text-text-2")}>
        {formatClock(summary.closes!)}
        {summary.closesNextDay && <sup aria-hidden>+1</sup>}
      </span>
    </span>
  );
}
