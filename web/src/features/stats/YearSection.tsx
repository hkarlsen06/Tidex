import { useRef } from "react";
import { t, tx } from "@/i18n";
import { cn } from "@/ui";
import { useGridFocus } from "@/ui/useGridFocus";
import { compact, money, monthName, percent, shortMonthName } from "./format";
import { type EmploymentYear, employmentHasShifts, type MonthSlot, type Standing, type YearSlots } from "./lattice";
import { useTweened, useWidth } from "./motion";
import {
  averageText,
  ChartTable,
  FadeText,
  fadeHidden,
  EmploymentInfoButton,
  EmploymentMarks,
  EmploymentSwatch,
  type EmploymentScale,
  MonthLetters,
  ScaleLabel,
  SectionHeader,
  HEADER_TO_BODY,
  STANDALONE_SCALE,
  employmentY,
} from "./parts";

const INCOME_HEIGHT = 148;
const INCOME_TOP = 14;
const GUTTER = 32;
const BAR_WIDTH = 16;
const INCOME_SCALE: EmploymentScale = { height: INCOME_HEIGHT, top: INCOME_TOP, bottom: INCOME_HEIGHT - 0.5 };
const LABEL_FADE = "transition-opacity duration-200 motion-reduce:transition-none";

/** Places the month on screen in its year: how its pay stands against the other months and the year's average. */
export function YearSection({ year, currency, onSelectMonth }: { year: YearSlots; currency: string; onSelectMonth: (month: number) => void }) {
  const frame = useRef<HTMLDivElement>(null);
  const width = useWidth(frame);
  const plotWidth = Math.max(width - GUTTER * 2, 0);
  const column = plotWidth / 12;
  const hasPay = year.total > 0;
  const incomeY = (amount: number) => INCOME_HEIGHT - (year.yMax > 0 ? Math.min(amount / year.yMax, 1) : 0) * (INCOME_HEIGHT - INCOME_TOP);
  const barHeights = useTweened(year.months.map((m) => Math.max((year.yMax > 0 ? m.earnings / year.yMax : 0) * (INCOME_HEIGHT - INCOME_TOP), 2)));
  const employmentValues = useTweened(year.employment.months.map((m) => (m.kind === "noShifts" ? 0 : m.value)));
  const [averageY] = useTweened([incomeY(year.perPaidMonth ?? 0)]);
  const pay = (amount: number) => money(amount, currency);
  const headline = standingText(year, pay);
  // The average fades out where it stood, with its last figure, so the legend beside it holds still.
  const lastAverage = useRef(year.perPaidMonth);
  if (year.perPaidMonth !== null) lastAverage.current = year.perPaidMonth;
  const focusEmployment = year.employment.months[year.focus - 1];
  const focusPercent = focusEmployment && focusEmployment.kind !== "noShifts" ? percent(Math.round(focusEmployment.value)) : "–";
  const employmentCaption = (
    <>
      <span className="[&_strong]:font-semibold [&_strong]:text-text">
        {tx("stats.year.employment", focusPercent, shortMonthName({ year: year.year, month: year.focus }))}
      </span>
      <span>{averageText(year.employment.average)}</span>
    </>
  );
  const monthValue = (month: MonthSlot) => {
    const employment = year.employment.months[month.id - 1]!;
    const share = employment.kind === "noShifts" ? null : percent(employment.value);
    return share ? `${pay(month.earnings)}, ${share} ${t("stats.charts.employment.employment")}` : pay(month.earnings);
  };
  const title = t("stats.charts.yearlyIncome.title", String(year.year));
  const focus = useGridFocus(year.months.map((month) => month.id), { columns: 12, preferred: year.focus });

  return (
    <section data-testid="stats-year">
      <header className="flex flex-col gap-2">
        <div className="flex min-h-5 flex-wrap items-center gap-x-3 gap-y-1 text-caption text-text-3">
          <h2 className="me-auto font-semibold tracking-[0.14em] tabular-nums">{year.year}</h2>
          <PayLegend visible={hasPay} />
          {lastAverage.current !== null && (
            <span
              aria-hidden={year.perPaidMonth === null || undefined}
              className={cn("flex items-center gap-1 whitespace-nowrap tabular-nums [&_strong]:font-semibold [&_strong]:text-text-2", fadeHidden(year.perPaidMonth === null))}
            >
              <svg aria-hidden width="14" height="2" viewBox="0 0 14 2" className="text-text-2">
                <line x1="0" x2="14" y1="1" y2="1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="1 4" />
              </svg>
              {tx("stats.year.averageAll", pay(lastAverage.current))}
            </span>
          )}
        </div>
        <p className="min-h-[1.25em] text-title3 font-semibold text-balance text-text [&_strong]:font-semibold">
          <FadeText id={`${year.year}:${year.focus}:${JSON.stringify(year.standing)}`}>{headline}</FadeText>
        </p>
      </header>

      <div ref={frame} dir="ltr" className="relative mt-6 sm:mt-8">
        {/* Mounted once measured, so it starts on the month instead of sliding in from the edge. */}
        {width > 0 && (
          <div
            aria-hidden
            className="absolute -top-2 -bottom-2 rounded-sm bg-separator transition-[left] duration-300 ease-spring motion-reduce:transition-none"
            style={{ left: GUTTER + (year.focus - 1) * column + 1, width: Math.max(column - 2, 0) }}
          />
        )}
        <svg width={width} height={INCOME_HEIGHT} viewBox={`0 0 ${width} ${INCOME_HEIGHT}`} role="img" aria-label={title} className="relative block overflow-visible">
          <g transform={`translate(${GUTTER} 0)`}>
            <g opacity={hasPay ? 1 : 0} className={LABEL_FADE}>
              <line x1="0" x2={plotWidth} y1={INCOME_TOP} y2={INCOME_TOP} className="stroke-separator" strokeDasharray="2 4" />
              {year.months.map((month, index) => (
                <Bar key={month.id} month={month} height={barHeights[index] ?? 2} x={index * column + (column - BAR_WIDTH) / 2} isFocus={month.id === year.focus} />
              ))}
              <line x1="0" x2={plotWidth} y1={averageY} y2={averageY} className="stroke-text-2" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="1 4" />
            </g>
            <line x1="0" x2={plotWidth} y1={INCOME_HEIGHT - 0.5} y2={INCOME_HEIGHT - 0.5} className="stroke-separator" />
            <EmploymentMarks months={year.employment.months} values={employmentValues} width={plotWidth} scale={INCOME_SCALE} lineClass="text-employment" marksEmptyMonths={false} />
          </g>
          <ScaleLabel x={GUTTER - 6} y={INCOME_TOP} text={compact(year.yMax)} anchor="end" className={cn(LABEL_FADE, !hasPay && "opacity-0")} />
          <ScaleLabel x={width} y={INCOME_TOP} text={percent(100)} anchor="end" className={cn("fill-employment", LABEL_FADE, !employmentHasShifts(year.employment) && "opacity-0")} />
        </svg>
        <div className="mt-2" style={{ paddingInline: GUTTER }}>
          <MonthLetters focus={year.focus} currentMonth={year.currentMonth} />
        </div>
        <div role="group" aria-label={title} onKeyDown={focus.onKeyDown} className="absolute inset-y-0 grid grid-cols-12" style={{ insetInlineStart: GUTTER, insetInlineEnd: GUTTER }}>
          {year.months.map((month) => (
            <button
              key={month.id}
              type="button"
              aria-label={`${monthName({ year: year.year, month: month.id })}, ${monthValue(month)}`}
              aria-current={month.id === year.focus ? "true" : undefined}
              onClick={() => month.id !== year.focus && onSelectMonth(month.id)}
              className="rounded-sm transition-colors hover:bg-link/8 focus-visible:bg-link/8 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus active:bg-link/15 active:duration-100"
              data-month={month.id}
              {...focus.item(month.id)}
            />
          ))}
        </div>
      </div>
      <ChartTable
        caption={`${title}: ${typeof headline === "string" ? headline : ""}`}
        head={[t("common.month"), t("shifts.earningsSection"), t("stats.charts.employment.employment")]}
        rows={year.months.map((month, index) => {
          const employment = year.employment.months[index]!;
          return [monthName({ year: year.year, month: month.id }), pay(month.earnings), employment.kind === "noShifts" ? "–" : percent(employment.value)];
        })}
      />

      <div className="mt-5 flex items-center gap-2 text-footnote text-text-2 tabular-nums" data-testid="stats-employment-caption">
        <EmploymentSwatch />
        <p className="flex min-w-0 flex-1 flex-wrap gap-x-3 text-pretty">{employmentCaption}</p>
        <EmploymentInfoButton fullTimeHoursPerWeek={year.employment.fullTimeHoursPerWeek} />
      </div>
    </section>
  );
}

function PayLegend({ visible }: { visible: boolean }) {
  return (
    <span className={cn("flex items-center gap-1 whitespace-nowrap", fadeHidden(!visible))} aria-hidden={!visible}>
      <svg aria-hidden width="10" height="11" viewBox="0 0 10 11">
        <rect x="0" y="4" width="4" height="7" rx="1" className="fill-brand" opacity="0.5" />
        <rect x="6" width="4" height="11" rx="1" className="fill-brand" />
      </svg>
      {t("stats.legend.pay")}
    </span>
  );
}

function standingText(year: YearSlots, pay: (amount: number) => string) {
  const standing: Standing = year.standing;
  switch (standing.kind) {
    case "noPayInYear":
      return <span className="text-text-3">{t("stats.noPayIn", String(year.year))}</span>;
    case "noPayInMonth":
      return <span className="text-text-3">{t("stats.noPayIn", monthName({ year: year.year, month: year.focus }))}</span>;
    case "nothingPlanned":
      return <span className="text-text-3">{t("stats.hero.nothingPlanned")}</span>;
    case "best":
      return t("stats.standing.best");
    case "againstAverage":
      // A weak month is not drawn as a failure, so only the month above average gets a color.
      return standing.difference >= 0 ? (
        <span className="[&_strong]:text-success">{tx("stats.standing.above", pay(standing.difference))}</span>
      ) : (
        <span>{tx("stats.standing.below", pay(-standing.difference))}</span>
      );
  }
}

function Bar({ month, height, x, isFocus }: { month: MonthSlot; height: number; x: number; isFocus: boolean }) {
  const outline = month.isAhead && month.earnings > 0;
  const radius = Math.min(3, height / 2);
  const restFill = month.earnings > 0 ? "fill-brand/50" : "fill-border";
  const restStroke = month.earnings > 0 ? "stroke-brand/50" : "stroke-border";
  const y = INCOME_HEIGHT - height;
  return (
    <g aria-hidden>
      <rect x={x} y={y} width={BAR_WIDTH} height={height} rx={radius} className={isFocus ? "fill-brand" : restFill} opacity={outline ? 0 : 1} />
      <rect
        x={x}
        y={y}
        width={BAR_WIDTH}
        height={height}
        rx={radius}
        fill="none"
        strokeWidth="1.5"
        strokeDasharray="3 2.5"
        className={isFocus ? "stroke-link" : restStroke}
        opacity={outline ? 1 : 0}
      />
    </g>
  );
}

/** The year's employment on its own, with no focus month. */
export function EmploymentSection({ year, currentMonth, employment }: { year: number; currentMonth: number | null; employment: EmploymentYear }) {
  const frame = useRef<HTMLDivElement>(null);
  const width = useWidth(frame);
  const scale = STANDALONE_SCALE;
  const values = useTweened(employment.months.map((m) => (m.kind === "noShifts" ? 0 : m.value)));
  const averageValue = employment.average.kind === "average" ? employment.average.value : null;
  const [averageY] = useTweened([employmentY(scale, averageValue ?? 0)]);
  const title = t("stats.charts.employment.title");
  return (
    <section data-testid="stats-employment">
      <SectionHeader
        title={t("stats.employment.title")}
        sentence={averageText(employment.average)}
        sentenceKey={`${year}:${JSON.stringify(employment.average)}`}
        trailing={<EmploymentInfoButton fullTimeHoursPerWeek={employment.fullTimeHoursPerWeek} />}
      />
      <div dir="ltr" className={cn(HEADER_TO_BODY, "ps-8")}>
        <MonthLetters focus={null} currentMonth={currentMonth} />
        <div ref={frame} className="relative mt-2">
          <svg width={width} height={scale.height} viewBox={`0 0 ${width} ${scale.height}`} role="img" aria-label={title} className="block overflow-visible">
            <line x1="0" x2={width} y1={scale.top} y2={scale.top} className="stroke-separator" strokeDasharray="2 4" />
            <line x1="0" x2={width} y1={scale.bottom} y2={scale.bottom} className="stroke-separator" />
            <line
              x1="0"
              x2={width}
              y1={averageY}
              y2={averageY}
              className="stroke-employment"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeDasharray="1 4"
              opacity={averageValue === null ? 0 : 1}
            />
            <EmploymentMarks months={employment.months} values={values} width={width} scale={scale} lineClass="text-text-3" />
            <ScaleLabel x={-6} y={scale.top} text={percent(100)} anchor="end" />
          </svg>
        </div>
      </div>
      <ChartTable
        caption={title}
        head={[t("common.month"), title]}
        rows={employment.months.map((month, index) => [
          monthName({ year, month: index + 1 }),
          month.kind === "noShifts" ? percent(0) : percent(month.value),
        ])}
      />
    </section>
  );
}
