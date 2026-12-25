import { CheckCircle2, CircleUserRound, Info, User, Users, X } from "lucide-react";
import { Fragment, type ReactNode, useCallback, useMemo, useState } from "react";
import { useUserSettings } from "@/data/settings";
import { t } from "@/i18n";
import { CalendarGrid, workplaceColors } from "@/features/schedule/CalendarGrid";
import { CellModeSwitch } from "@/features/schedule/CellModeSwitch";
import { NO_PREVIEW } from "@/features/schedule/copyPreview";
import { IDLE, toggled, withDragged } from "@/features/schedule/interaction";
import type { CellMode } from "@/features/schedule/prefs";
import { useScheduleData } from "@/features/schedule/useScheduleData";
import { formatDate, localDate, monthGridDays } from "@/features/shifts/dates";
import { formatClock, formatEndClock } from "@/features/shifts/format";
import { clock } from "@/features/shifts/time";
import type { Amount } from "@/features/schedule/model";
import { Button, cn, formatMoney, Money } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { Swap } from "@/ui/Swap";
import { dayMarkers, earningsOf, friendDaySummary, groupByDate, headerAmounts, monthEarnings, selectionEarnings } from "./calendar";
import { type FriendShift } from "./schedule";

type Props = {
  year: number;
  month: number;
  /** The shifts as the grid dates them: the viewer's clock or the friend's. */
  shown: readonly FriendShift[];
  /** The shifts as the friend recorded them, which the month's total counts. */
  recorded: readonly FriendShift[];
  friendName: string;
  showEarnings: boolean;
  currencyOf: (shift: FriendShift) => string;
  jobNameOf: (shift: FriendShift) => string | null;
  /** The friend's jobs, whose colours tint the days; a shift without a job takes the default one's. */
  jobs: readonly { id: string; color?: string | null; is_default?: boolean | null }[];
  cellMode: CellMode;
  onCellMode: (mode: CellMode) => void;
  superimposing: boolean;
  /** Both calendars are on one clock, so their times compare. */
  canMarkOverlap: boolean;
  /** "Your time" or "Their time", or the unknown-zone note. Shown while nothing is selected or superimposed. */
  timeControl: ReactNode;
  /** Opens the day's shifts: the details of one, or a list of several. */
  onOpenDay: (shifts: readonly FriendShift[]) => void;
  /** Dates a push named, which pulse for a moment. */
  highlighted?: ReadonlySet<string>;
};

/** A friend's month as Schedule's grid: hours or pay per day, multi-day totals, and the viewer's own shifts laid over it (SharedShiftsCalendarView). */
export function FriendCalendar({
  year,
  month,
  shown,
  recorded,
  friendName,
  showEarnings,
  currencyOf,
  jobNameOf,
  jobs,
  cellMode,
  onCellMode,
  superimposing,
  canMarkOverlap,
  timeControl,
  onOpenDay,
  highlighted,
}: Props) {
  const [selected, setSelected] = useState<readonly string[]>([]);
  // A new month starts with nothing selected; the calendar stays mounted so its grid can slide over.
  const [selectedMonth, setSelectedMonth] = useState(`${year}-${month}`);
  if (selectedMonth !== `${year}-${month}`) {
    setSelectedMonth(`${year}-${month}`);
    setSelected([]);
  }
  const own = useScheduleData(year, month);
  const colorStyle = useUserSettings()?.calendar_content_color_style;
  // The viewer's own days, laid over while superimposing, stay in the text colour, as on iOS.
  const jobColors = superimposing ? null : workplaceColors(jobs, colorStyle);
  const days = useMemo(() => monthGridDays(year, month), [year, month]);
  const friendByDate = useMemo(() => groupByDate(shown), [shown]);
  const selecting = showEarnings && !superimposing;
  const dates = selecting ? selected.filter((date) => friendByDate.has(date)) : [];
  const mode: CellMode = showEarnings ? cellMode : "hours";

  const ownByDate = useMemo(() => {
    const byDate = new Map<string, { startTime: string; endTime: string }[]>();
    for (const { shift } of own?.priced.shifts ?? []) {
      byDate.set(shift.shift_date, [...(byDate.get(shift.shift_date) ?? []), { startTime: clock(shift.start_time), endTime: clock(shift.end_time) }]);
    }
    return byDate;
  }, [own]);
  const markers = useMemo(() => (superimposing ? dayMarkers(friendByDate, ownByDate, canMarkOverlap) : undefined), [superimposing, friendByDate, ownByDate, canMarkOverlap]);

  // While superimposing the cells show the viewer's own day; the friend's stay behind a placeholder.
  const summaries = useMemo(() => {
    if (superimposing) return new Map([...(own?.summaries ?? [])].map(([date, summary]) => [date, { ...summary, hasConflict: false }]));
    const defaultJobId = jobs.find((job) => job.is_default)?.id ?? null;
    return new Map(
      [...friendByDate].map(([date, list]) => {
        const day = friendDaySummary(list, currencyOf);
        return [date, { ...day, openJobId: day.openJobId ?? defaultJobId, closeJobId: day.closeJobId ?? defaultJobId }];
      }),
    );
  }, [superimposing, own, friendByDate, currencyOf, jobs]);

  const selectable = useCallback((date: string) => friendByDate.has(date), [friendByDate]);
  const openDay = (date: string) => {
    const shifts = friendByDate.get(date);
    if (shifts) onOpenDay(shifts);
  };
  const onDay = (date: string) => {
    if (!selectable(date)) return;
    if (selecting) setSelected(toggled(dates, date));
    else openDay(date);
  };
  const onSweep = (visited: string[]) => {
    if (selecting) setSelected(withDragged(dates, visited, selectable));
    else if (visited.length === 1) openDay(visited[0]!);
  };

  const footer = dates.length > 0 ? "selection" : !superimposing && timeControl ? "time" : "none";
  const totals = headerAmounts(dates.length > 0 ? selectionEarnings(friendByDate, dates, currencyOf) : monthEarnings(recorded, year, month, currencyOf));

  function label(date: string, today: boolean) {
    const parts = [formatDate(date, { weekday: "long", day: "numeric", month: "long" })];
    if (today) parts.push(t("common.today"));
    const friend = friendByDate.get(date) ?? [];
    const mine = ownByDate.get(date) ?? [];
    const range = (s: { startTime: string; endTime: string }) => t("calendar.accessibility.timeRange", formatClock(s.startTime), formatEndClock(s.endTime));
    if (superimposing && mine.length > 0) {
      parts.push(t("calendar.accessibility.yourShift"), ...mine.map(range));
      const net = own?.summaries.get(date)?.net ?? [];
      if (mode === "money" && net.length > 0) parts.push(net.map((n) => formatMoney(n.amount, n.currency)).join(", "));
    }
    if (friend.length > 0) {
      parts.push(t("calendar.accessibility.friendShift", friendName));
      const names = [...new Set(friend.map(jobNameOf).filter((name): name is string => !!name))];
      parts.push(...names);
      if (!superimposing) {
        parts.push(...friend.map(range));
        if (mode === "money" && showEarnings) {
          parts.push(...earningsOf(friend, currencyOf).map((e) => formatMoney(e.net, e.currency)));
          if (friend.some((shift) => shift.excluded)) parts.push(t("shifts.excludedFromTotal"));
        }
      }
    }
    if (markers?.get(date) === "both") parts.push(t("sharing.superimpose.legendBoth"));
    return parts.join(", ");
  }

  return (
    <div className="flex flex-col gap-3" data-testid="friend-calendar">
      <Collapse open={showEarnings} gap={12}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1" data-testid="friend-calendar-total">
          {totals.primary !== null ? (
            <MoneySum amounts={totals.primary} className="animate-fade-in text-headline font-semibold text-text" />
          ) : (
            <span className="animate-fade-in text-headline font-semibold text-text">—</span>
          )}
          {totals.secondary !== null && <span className="tabular-nums text-footnote text-text-2">{totals.secondary.map((a) => formatMoney(a.amount, a.currency)).join(" + ")}</span>}
        </div>
      </Collapse>
      <CalendarGrid
        days={days}
        summaries={summaries}
        today={localDate()}
        mode={mode}
        jobColors={jobColors}
        interaction={selecting ? { kind: "selecting", dates } : IDLE}
        preview={NO_PREVIEW}
        selectable={selectable}
        onDay={onDay}
        onSweep={onSweep}
        markers={markers}
        labelOf={label}
        highlighted={highlighted}
        highlightTone="purple"
      />
      {/* Under the grid, so showing it doesn't move the month. */}
      <Collapse open={superimposing} gap={12}>
        <Legend friendName={friendName} />
      </Collapse>
      <Collapse open={showEarnings} gap={12}>
        <CellModeSwitch cellMode={cellMode} onCellMode={onCellMode} />
      </Collapse>
      {/* The selection bar takes the time control's place while days are picked; the two crossfade. */}
      <Collapse open={footer !== "none"} gap={12}>
        <Swap id={footer}>
          {footer === "selection" ? (
            <div className="flex items-center gap-2 rounded-2xl bg-surface p-2" role="region" aria-label={t("common.accessibility.selectedCount", dates.length)} data-testid="friend-selection-bar">
              {dates.length === 1 ? (
                <Button variant="secondary" className="min-h-11 flex-1 animate-fade-in" onClick={() => openDay(dates[0]!)}>
                  <Info className="size-5" aria-hidden />
                  {t("shifts.details")}
                </Button>
              ) : (
                <p className="flex min-h-11 flex-1 animate-fade-in items-center justify-center gap-2 text-callout font-semibold text-text" aria-live="polite">
                  <CheckCircle2 className="size-5" aria-hidden />
                  <span className="tabular-nums" aria-label={t("common.accessibility.selectedCount", dates.length)}>
                    {dates.length}
                  </span>
                </p>
              )}
              <Button variant="secondary" className="min-h-11 flex-1" onClick={() => setSelected([])}>
                <X className="size-5" aria-hidden />
                {t("common.cancel")}
              </Button>
            </div>
          ) : (
            timeControl
          )}
        </Swap>
      </Collapse>
    </div>
  );
}

/** Pay in one or more currencies. Amounts in different currencies stay apart. */
export function MoneySum({ amounts, className }: { amounts: readonly Amount[]; className?: string }) {
  return (
    <span className={cn("inline-flex flex-wrap items-baseline gap-x-1", className)}>
      {amounts.map((a, i) => (
        <Fragment key={a.currency}>
          {i > 0 && <span aria-hidden>+</span>}
          <Money amount={a.amount} currency={a.currency} />
        </Fragment>
      ))}
    </span>
  );
}

/** What the superimposed markers mean, on one line when they fit. */
function Legend({ friendName }: { friendName: string }) {
  const rows = [
    { icon: <Users className="size-4 text-link" aria-hidden />, text: t("sharing.superimpose.legendBoth") },
    { icon: <User className="size-4 text-text" aria-hidden />, text: t("sharing.superimpose.legendOnlyYou") },
    { icon: <CircleUserRound className="size-4 text-purple" aria-hidden />, text: t("sharing.superimpose.legendOnlyFriend", friendName) },
  ];
  return (
    <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1.5 px-1" data-testid="superimpose-legend">
      {rows.map(({ icon, text }) => (
        <li key={text} className="flex items-center gap-2 text-footnote text-text-2">
          {icon}
          {text}
        </li>
      ))}
    </ul>
  );
}
