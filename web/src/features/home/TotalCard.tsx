import { earnedSoFar, type JobCurrencyAggregateEntry } from "@payroll";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { ChartLine, Info, TrendingDown, TrendingUp } from "lucide-react";
import { useId, useState } from "react";
import { t } from "@/i18n";
import { cn, formatMoney, Money } from "@/ui";
import { PlaceholderBar } from "./CardParts";
import { monthName, percentText } from "./format";
import { wholePercent } from "./model";
import type { TotalFigures } from "./useHomeData";

/**
 * The month's pay at the top of Home (TotalCard): after tax when the main currency has tax, with
 * one subtitle and the change from last month. Mixed currencies open a breakdown.
 */
export function TotalCard({ total, year, month }: { total: TotalFigures | null; year: number; month: number }) {
  const [open, setOpen] = useState(false);
  const hintId = useId();
  const loading = total === null;
  const main = total ? (total.taxEnabled ? (total.net ?? total.gross) : total.gross) : 0;
  const dashes = loading || main === 0;
  const mixed = !!total?.aggregate.hasMixedCurrency;

  const body = (
    <>
      <p className="flex h-5 items-center justify-center gap-1 text-subheadline font-medium text-text-2">
        {!dashes && total && (
          <>
            <span className="truncate">
              {t(total.taxEnabled ? "dashboard.total.caption.afterTax" : "dashboard.total.caption.beforeTax", monthName(year, month))}
            </span>
            {mixed && <Info className="size-4 shrink-0" aria-hidden />}
          </>
        )}
      </p>
      <div className="flex h-[5.5rem] items-center justify-center">
        {dashes || !total ? (
          <PlaceholderBar width={200} height={56} className="rounded-lg" />
        ) : (
          <Money
            amount={main}
            currency={total.currency}
            className="max-w-full truncate text-[clamp(2.5rem,15vw,4.5rem)] leading-none font-medium tracking-tight text-text"
          />
        )}
      </div>
      <div className="flex min-h-6 items-center justify-center pb-2 text-body text-text-2">
        <Subtitle total={total} main={main} dashes={dashes} />
      </div>
      <div className="flex h-8 items-center justify-center">
        {total && total.change !== null && <ChangeBadge change={total.change} />}
      </div>
    </>
  );

  const className = "flex w-full flex-col items-center gap-1 pt-5 pb-4 text-center";
  if (!mixed || !total) return <section aria-label={t("tabs.home")} data-testid="home-total" className={className}>{body}</section>;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger aria-describedby={hintId} data-testid="home-total" className={cn(className, "rounded-card")}>
        {body}
        <span id={hintId} className="sr-only">
          {t("dashboard.total.mixedCurrencyHint")}
        </span>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        sideOffset={4}
        className="z-50 max-h-[260px] w-[min(280px,calc(100vw-2rem))] min-w-[220px] overflow-y-auto rounded-lg bg-surface p-4 shadow-floating"
      >
        <MixedCurrencyBreakdown entries={total.aggregate.secondary} />
      </PopoverContent>
    </Popover>
  );
}

/** The totals in the month's other currencies, never converted (MixedCurrencyBreakdownPopover). */
export function MixedCurrencyBreakdown({ entries }: { entries: readonly JobCurrencyAggregateEntry[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {entries.map((entry, i) => (
        <li key={entry.key} className={cn("flex items-start gap-3 text-subheadline", i > 0 && "border-t border-separator pt-2")}>
          <span className="min-w-0 flex-1 text-text">{entry.jobName}</span>
          <span className="text-end text-text-2 tabular-nums">{formatMoney(entry.displayAmount, entry.currency)}</span>
        </li>
      ))}
    </ul>
  );
}

function Subtitle({ total, main, dashes }: { total: TotalFigures | null; main: number; dashes: boolean }) {
  if (!total || dashes) return dashes ? <PlaceholderBar width={120} height={16} strong className="rounded-xs" /> : null;
  const earned = earnedSoFar(
    { gross: total.gross, net: total.net ?? total.gross, supplement: 0, completedGross: total.completedGross, completedNet: total.completedNet ?? total.completedGross },
    total.taxEnabled,
    total.plannedCount,
  );
  const hasFutureShifts = total.plannedCount > 0 && main !== (total.taxEnabled ? (total.completedNet ?? total.completedGross) : total.completedGross);
  if (earned !== null) {
    return (
      <span className="inline-flex flex-wrap items-baseline justify-center gap-1">
        <Money amount={earned} currency={total.currency} />
        <span>{t("dashboard.earnedToDate")}</span>
      </span>
    );
  }
  if (!hasFutureShifts && total.taxEnabled && total.gross > 0 && total.gross !== main) {
    return (
      <span className="inline-flex flex-wrap items-baseline justify-center gap-1">
        <Money amount={total.gross} currency={total.currency} />
        <span>{t("dashboard.beforeTax")}</span>
      </span>
    );
  }
  if (hasFutureShifts && total.plannedCount > 0) return <span>{t("dashboard.plannedShiftCount", total.plannedCount)}</span>;
  if (total.shiftCount > 0) return <span>{t("common.shiftCount", total.shiftCount)}</span>;
  return null;
}

/** "+17% vs previous month" on a green, red or grey pill (MonthlyEarningsChangeBadge). */
export function ChangeBadge({ change }: { change: number }) {
  const whole = wholePercent(change);
  const Icon = whole > 0 ? TrendingUp : whole < 0 ? TrendingDown : ChartLine;
  const tone = whole > 0 ? "bg-success/12 text-success" : whole < 0 ? "bg-danger/12 text-danger" : "bg-text-2/12 text-text-2";
  return (
    <span className={cn("inline-flex items-center gap-2 rounded-full px-2 py-1.5", tone)}>
      <Icon className="size-3.5 shrink-0" strokeWidth={2.5} aria-hidden />
      <span className="truncate text-footnote font-medium">{t("stats.change.vsPreviousMonth", percentText(whole))}</span>
    </span>
  );
}
