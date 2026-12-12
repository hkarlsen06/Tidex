import { useEffect, useState } from "react";
import { currentLocale, t } from "@/i18n";
import { cn } from "@/ui";
import { type GridFocusItem, useGridFocus } from "@/ui/useGridFocus";
import { hours, money, monthName, weekdayAndDate, weekdayLetters, weekNumber } from "./format";
import type { DayCell, DayMark, WeekRow, Weeks, WeeksHeadline } from "./lattice";
import { FadeText, HEADER_TO_BODY, ROW_HEIGHT, RowTotal, SectionHeader } from "./parts";
import type { DayStats } from "./types";

/** The month as six ISO weeks of seven days, each day marked by what it pays. */
export function WeeksGrid({ weeks, currency }: { weeks: Weeks; currency: string }) {
  const [pinned, setPinned] = useState<number | null>(null);
  const monthKey = `${weeks.month.year}-${weeks.month.month}`;
  useEffect(() => setPinned(null), [monthKey]);

  const cells = weeks.rows.flatMap((row) => row.cells);
  const days = cells.flatMap((cell) => cell.kind === "day" ? [cell.stats] : []);
  const today = cells.find((cell) => cell.kind === "day" && cell.isToday);
  const focus = useGridFocus(days.map(({ day }) => day), {
    columns: 7,
    firstColumn: cells.findIndex((cell) => cell.kind === "day"),
    preferred: pinned ?? (today?.kind === "day" ? today.stats.day : undefined),
  });
  const monthLabel = monthName(weeks.month, weeks.showsYear);
  const pay = (amount: number) => money(amount, currency);
  const headline = headlineText(weeks.headline, monthLabel, pay);

  const dayParts = (day: DayStats): string[] => {
    const date = weekdayAndDate(weeks.month, day.day);
    if (day.shifts > 0) {
      return [date, t("common.shiftCount", day.shifts + day.otherCurrencyShifts), t("stats.weeks.hours", hours(day.hours)), pay(day.earnings)];
    }
    if (day.otherCurrencyShifts > 0) return [date, t("stats.weeks.otherCurrencyShift")];
    return [date, t("stats.weeks.noShift")];
  };
  const payLine = (day: DayStats) => [weekdayAndDate(weeks.month, day.day), pay(day.earnings)].join(" · ");

  const pinnedDay = pinned === null ? undefined : days.find((day) => day.day === pinned);
  const readout = pinnedDay
    ? dayParts(pinnedDay).join(" · ")
    : weeks.readout.kind === "day"
      ? dayParts(weeks.readout.day).join(" · ")
      : weeks.readout.kind === "bestDay"
        ? t("stats.weeks.bestDay", payLine(weeks.readout.day))
        : weeks.readout.kind === "biggestDay"
          ? t("stats.weeks.biggestDay", payLine(weeks.readout.day))
          : t("stats.weeks.hint");

  const letters = weekdayLetters();
  const weekdayNames = Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(currentLocale(), { weekday: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, 1 + i))),
  );

  return (
    <section className="@container" data-testid="stats-weeks">
      <SectionHeader title={t("stats.weeks.title")} sentence={headline} sentenceKey={`${monthKey}:${JSON.stringify(weeks.headline)}`} trailing={<Legend />} />
      <table className={cn(HEADER_TO_BODY, "w-full table-fixed border-collapse")} data-testid="stats-weeks-grid">
        <caption className="sr-only">{`${t("stats.weeks.title")}: ${typeof headline === "string" ? headline : monthLabel}`}</caption>
        <colgroup>
          <col className="w-[clamp(26px,9.5cqi,34px)]" />
          {letters.map((_, i) => (
            <col key={i} />
          ))}
          <col className="w-[clamp(84px,30cqi,124px)]" />
        </colgroup>
        <thead>
          <tr className="text-caption2 font-medium text-text-3">
            <th scope="col" className="pe-1 text-end font-medium wrap-anywhere">
              {t("stats.weeks.weekColumn")}
            </th>
            {letters.map((letter, i) => (
              <th key={i} scope="col" className="pb-1 font-medium">
                <span aria-hidden>{letter}</span>
                <span className="sr-only">{weekdayNames[i]}</span>
              </th>
            ))}
            <th scope="col" className="text-end font-medium">
              {t("stats.weeks.totalColumn")}
            </th>
          </tr>
        </thead>
        <tbody onKeyDown={focus.onKeyDown}>
          {weeks.rows.map((row) => (
            <Row key={row.id} row={row} focusItem={focus.item} pinned={pinned} onTap={(day) => setPinned((current) => (current === day ? null : day))} dayLabel={(day) => dayParts(day).join(", ")} pay={pay} />
          ))}
        </tbody>
      </table>
      <p className="mt-4 min-h-[1.35em] text-footnote text-balance text-text-2 tabular-nums" aria-live="polite" data-testid="stats-weeks-readout">
        <FadeText id={readout}>{readout}</FadeText>
      </p>
    </section>
  );
}

function headlineText(headline: WeeksHeadline, month: string, pay: (amount: number) => string) {
  switch (headline.kind) {
    case "noShifts":
      return <span className="text-text-3">{t("shifts.empty.noShiftsInMonth", month)}</span>;
    case "noPay":
      return <span className="text-text-3">{t("stats.noPayIn", month)}</span>;
    case "soFar":
      return t("stats.weeks.soFar", pay(headline.amount), headline.week);
    case "best":
      return t("stats.weeks.best", headline.week, pay(headline.amount));
    case "busiestAhead":
      return t("stats.weeks.busiestAhead", headline.week);
    case "total":
      return t("stats.year.total", pay(headline.amount), month);
  }
}

function Legend() {
  return (
    <span className="flex items-center gap-1 font-normal tracking-normal normal-case" aria-hidden>
      <svg width="8" height="8" viewBox="0 0 8 8">
        <circle cx="4" cy="4" r="4" className="fill-brand" />
      </svg>
      <span className="pe-1">{t("stats.weeks.worked")}</span>
      <svg width="8" height="8" viewBox="0 0 8 8">
        <circle cx="4" cy="4" r="3.25" fill="none" strokeWidth="1.5" className="stroke-link" />
      </svg>
      <span>{t("stats.weeks.scheduled")}</span>
    </span>
  );
}

function Row({
  row,
  focusItem,
  pinned,
  onTap,
  dayLabel,
  pay,
}: {
  row: WeekRow;
  focusItem: GridFocusItem<number>;
  pinned: number | null;
  onTap: (day: number) => void;
  dayLabel: (day: DayStats) => string;
  pay: (amount: number) => string;
}) {
  const hasDays = row.cells.some((cell) => cell.kind === "day");
  const value = [
    row.total > 0 ? pay(row.total) : "–",
    t("common.shiftCount", row.shiftCount),
    ...(row.isPlannedOnly ? [t("stats.weeks.scheduled")] : []),
    ...(row.isCurrent ? [t("stats.charts.weeklyChart.thisWeek")] : []),
    ...(row.isBest ? [t("stats.accessibility.bestWeek")] : []),
  ].join(", ");
  const totalColor = row.isPlannedOnly ? "text-text-3" : row.isBest ? "text-text" : row.total > 0 ? "text-text-2" : "text-text-3";
  return (
    <tr style={{ height: ROW_HEIGHT }} data-current={row.isCurrent || undefined} data-best={row.isBest || undefined}>
      <th scope="row" className="relative pe-1 text-end align-middle font-normal">
        <span aria-hidden className={cn("absolute inset-y-[15px] start-0 w-[3px] rounded-full bg-brand transition-opacity duration-300", !row.isCurrent && "opacity-0")} />
        <span aria-hidden className={cn("text-caption tabular-nums", row.isCurrent ? "font-semibold text-link" : "text-text-3")}>
          {weekNumber(row.isoWeek)}
        </span>
        <span className="sr-only">{`${t("stats.accessibility.week", row.isoWeek)}: ${value}`}</span>
      </th>
      {row.cells.map((cell, column) => (
        <td key={column} className="p-0">
          <DayButton cell={cell} focusItem={focusItem} pinned={pinned} onTap={onTap} label={dayLabel} />
        </td>
      ))}
      <td aria-hidden className={totalColor}>
        <RowTotal best={row.isBest}>{hasDays ? (row.total > 0 ? pay(row.total) : "–") : ""}</RowTotal>
      </td>
    </tr>
  );
}

const diameter = (share: number) => 2 * (5 + 8 * Math.sqrt(share));
const MOTION = "transition-[r,opacity,transform] duration-300 ease-spring motion-reduce:transition-none";
const asStyle = (style: Record<string, string | number>) => style as React.CSSProperties;

/** A day's mark. Every layer is always present and only changes size or opacity, so a month change morphs the marks in place. */
function DayButton({ cell, focusItem, pinned, onTap, label }: { cell: DayCell; focusItem: GridFocusItem<number>; pinned: number | null; onTap: (day: number) => void; label: (day: DayStats) => string }) {
  const mark: DayMark = cell.kind === "day" ? cell.mark : { kind: "empty" };
  const stats = cell.kind === "day" ? cell.stats : null;
  const hasMark = mark.kind !== "empty";
  const hasOther = (stats?.otherCurrencyShifts ?? 0) > 0;
  const fill = mark.kind === "worked" ? diameter(mark.share) : 0;
  const ring = mark.kind === "scheduled" ? diameter(mark.share) : 0;
  const diamond = hasMark ? 7 : 12;
  const dotOpacity = cell.kind === "outside" ? 0.22 : hasMark || hasOther ? 0 : 0.82;
  const isToday = cell.kind === "day" && cell.isToday;
  const isPinned = stats !== null && pinned === stats.day;
  const marks = (
    <svg viewBox="-24 -24 48 48" aria-hidden className="h-full w-full">
      <circle r="2" className={cn("fill-text-3", MOTION)} style={asStyle({ opacity: dotOpacity })} />
      <circle className={cn("fill-brand", MOTION)} style={asStyle({ r: fill / 2 })} />
      <circle fill="none" strokeWidth="2" className={cn("stroke-link", MOTION)} style={asStyle({ r: Math.max(ring / 2 - 1, 0), opacity: ring > 0 ? 1 : 0 })} />
      <polygon
        points="0,-6 6,0 0,6 -6,0"
        fill="none"
        strokeWidth="1.6"
        className={cn("stroke-text-2", MOTION)}
        style={asStyle({ transform: `translate(${hasMark ? 11 : 0}px, ${hasMark ? -11 : 0}px) scale(${diamond / 12})`, opacity: hasOther ? 1 : 0 })}
      />
      <circle r="16.5" fill="none" strokeWidth="1.5" className={cn("stroke-text", MOTION)} style={asStyle({ opacity: isToday && !isPinned ? 0.7 : 0 })} />
      <circle r="16.5" fill="none" strokeWidth="2" className={cn("stroke-link", MOTION)} style={asStyle({ opacity: isPinned ? 1 : 0 })} />
    </svg>
  );
  if (stats === null) return <div aria-hidden style={{ height: ROW_HEIGHT }}>{marks}</div>;
  return (
    <button
      type="button"
      aria-pressed={isPinned}
      aria-label={label(stats)}
      onClick={() => onTap(stats.day)}
      className="block w-full rounded-md transition-colors hover:bg-text/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus active:bg-text/8 active:duration-100"
      style={{ height: ROW_HEIGHT }}
      data-day={stats.day}
      {...focusItem(stats.day)}
      data-mark={mark.kind}
    >
      {marks}
    </button>
  );
}
