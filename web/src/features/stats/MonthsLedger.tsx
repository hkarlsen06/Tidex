import { Star } from "lucide-react";
import { useRef } from "react";
import { t } from "@/i18n";
import { cn } from "@/ui";
import { hours, money, monthName, sentenceCase, shortMonthName } from "./format";
import { useTweened, useWidth } from "./motion";
import { ChartTable, HEADER_TO_BODY, ROW_HEIGHT, SectionHeader } from "./parts";
import type { MonthRow, Months, MonthsHeadline } from "./yearLattice";

const MONTH_COLUMN = 52;
const TOTAL_COLUMN = 75;
const GAP = 12;
const BAR_HEIGHT = 12;
const TICK_HEIGHT = 22;

/** Twelve rows, one per month, each with a bar for the year's pay and a tick for the same month a year earlier. */
export function MonthsLedger({ months, currency, onSelectMonth }: { months: Months; currency: string; onSelectMonth: (month: number) => void }) {
  const frame = useRef<HTMLDivElement>(null);
  const width = useWidth(frame);
  const barWidth = Math.max(width - MONTH_COLUMN - TOTAL_COLUMN - GAP * 2, 0);
  const share = (amount: number) => (months.yMax > 0 ? Math.min(amount / months.yMax, 1) : 0);
  const lengths = useTweened(months.rows.map((row) => share(row.earnings) * barWidth));
  const ticks = useTweened(months.rows.map((row) => share(row.previousEarnings) * barWidth));
  const pay = (amount: number) => money(amount, currency);
  const previousYear = months.year - 1;
  const title = t("stats.charts.yearlyIncome.title", String(months.year));
  const headline = headlineText(months.headline, months.year, pay);

  const legend = (
    <span className="flex items-center gap-1 font-normal tracking-normal normal-case tabular-nums" aria-hidden>
      <svg width="12" height="8" viewBox="0 0 12 8">
        <rect width="12" height="8" rx="2" className="fill-brand" />
      </svg>
      <span className="pe-1">{months.year}</span>
      <span className={cn("flex items-center gap-1", !months.hasPreviousYear && "invisible")}>
        <svg width="2" height="12" viewBox="0 0 2 12">
          <rect width="2" height="12" rx="1" className="fill-text-3" />
        </svg>
        {previousYear}
      </span>
    </span>
  );

  return (
    <section data-testid="stats-months">
      <SectionHeader title={t("stats.months.title")} sentence={headline} sentenceKey={`${months.year}:${JSON.stringify(months.headline)}`} trailing={legend} />
      <div ref={frame} className={HEADER_TO_BODY} role="group" aria-label={t("stats.months.title")}>
        {months.rows.map((row, index) => (
          <Row
            key={row.id}
            row={row}
            year={months.year}
            length={lengths[index] ?? 0}
            tick={ticks[index] ?? 0}
            barWidth={barWidth}
            hasPreviousYear={months.hasPreviousYear}
            pay={pay}
            onSelect={onSelectMonth}
          />
        ))}
      </div>
      <ChartTable
        caption={`${title}: ${typeof headline === "string" ? headline : ""}`}
        head={[t("common.month"), t("shifts.earningsSection"), t("stats.hours"), t("stats.shifts"), String(previousYear)]}
        rows={months.rows.map((row) => [
          monthName({ year: months.year, month: row.id }),
          pay(row.earnings),
          hours(row.hours),
          String(row.shifts),
          pay(row.previousEarnings),
        ])}
      />
    </section>
  );
}

function headlineText(headline: MonthsHeadline, year: number, pay: (amount: number) => string) {
  switch (headline.kind) {
    case "noPay":
      return <span className="text-text-3">{t("stats.noPayIn", String(year))}</span>;
    case "best":
      return t("stats.months.best", monthName({ year, month: headline.month }), pay(headline.amount));
    case "tied":
      return t("stats.year.perMonth", pay(headline.perPaidMonth));
  }
}

function Row({
  row,
  year,
  length,
  tick,
  barWidth,
  hasPreviousYear,
  pay,
  onSelect,
}: {
  row: MonthRow;
  year: number;
  length: number;
  tick: number;
  barWidth: number;
  hasPreviousYear: boolean;
  pay: (amount: number) => string;
  onSelect: (month: number) => void;
}) {
  const month = { year, month: row.id };
  const outline = row.isAhead && row.earnings > 0;
  const hasPay = row.earnings > 0;
  const barLength = hasPay ? Math.max(length, 3) : 0;
  const value = [
    pay(row.earnings),
    t("stats.weeks.hours", hours(row.hours)),
    t("common.shiftCount", row.shifts),
    ...(hasPreviousYear ? [t("stats.year.total", pay(row.previousEarnings), String(year - 1))] : []),
    ...(row.isBest ? [t("stats.accessibility.bestMonth")] : []),
    ...(row.isCurrent ? [t("stats.accessibility.thisMonth")] : []),
  ].join(", ");
  const totalColor = row.isBest ? "text-text" : hasPay ? "text-text-2" : "text-text-3";
  const fade = "transition-opacity duration-300 motion-reduce:transition-none";
  return (
    <button
      type="button"
      aria-label={`${monthName(month)}, ${value}`}
      onClick={() => onSelect(row.id)}
      className="flex w-full items-center rounded-md text-start transition-colors hover:bg-text/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus active:bg-text/8 active:duration-100"
      style={{ height: ROW_HEIGHT, gap: GAP }}
      data-month={row.id}
      data-best={row.isBest || undefined}
    >
      <span
        aria-hidden
        className={cn("relative truncate ps-2 text-caption", row.isCurrent ? "font-semibold text-link" : "text-text-2")}
        style={{ width: MONTH_COLUMN }}
      >
        {row.isCurrent && <span className="absolute inset-y-[15px] start-0 w-[3px] rounded-full bg-brand" />}
        {sentenceCase(shortMonthName(month))}
      </span>
      <svg aria-hidden width={barWidth} height={ROW_HEIGHT} viewBox={`0 0 ${barWidth} ${ROW_HEIGHT}`} className="shrink-0 overflow-visible">
        <circle cx="2" cy={ROW_HEIGHT / 2} r="2" className={cn("fill-text-3", fade)} opacity={hasPay ? 0 : 0.82} />
        <rect x="0" y={(ROW_HEIGHT - BAR_HEIGHT) / 2} width={barLength} height={BAR_HEIGHT} rx="3" className={cn("fill-brand", fade)} opacity={outline ? 0 : 1} />
        <rect
          x="0.75"
          y={(ROW_HEIGHT - BAR_HEIGHT) / 2 + 0.75}
          width={Math.max(barLength - 1.5, 0)}
          height={BAR_HEIGHT - 1.5}
          rx="3"
          fill="none"
          strokeWidth="1.5"
          strokeDasharray="3 2.5"
          className={cn("stroke-link", fade)}
          opacity={outline ? 1 : 0}
        />
        <rect x={tick - 1} y={(ROW_HEIGHT - TICK_HEIGHT) / 2} width="2" height={TICK_HEIGHT} rx="1" className={cn("fill-text-3", fade)} opacity={row.previousEarnings > 0 ? 1 : 0} />
      </svg>
      <span aria-hidden className={cn("flex items-center justify-end gap-0.5 text-footnote tabular-nums", totalColor)} style={{ width: TOTAL_COLUMN }}>
        <Star className={cn("size-2.5 shrink-0 fill-current", !row.isBest && "opacity-0")} aria-hidden />
        <span className={cn("truncate", row.isBest && "font-semibold")}>{hasPay ? pay(row.earnings) : "–"}</span>
      </span>
    </button>
  );
}
