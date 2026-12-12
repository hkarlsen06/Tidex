import { earnedSoFar, type JobCurrencyAggregateEntry } from "@payroll";
import { ChartLine, Info, TrendingDown, TrendingUp } from "lucide-react";
import { type ReactNode, useId } from "react";
import { t } from "@/i18n";
import { cn, Money } from "@/ui";
import { FittedNumber } from "@/ui/FittedNumber";
import { FadeKey, PlaceholderBar } from "./CardParts";
import { MixedCurrencyPopover } from "./MixedCurrencyPopover";
import { monthName, percentText } from "./format";
import { wholePercent } from "./model";
import type { TotalFigures } from "./useHomeData";

/**
 * The month's pay at the top of Home (TotalCard): after tax when the main currency has tax, with
 * one subtitle and the change from last month. Mixed currencies open a breakdown.
 */
export function TotalCard({ total, year, month }: { total: TotalFigures | null; year: number; month: number }) {
  const hintId = useId();
  const loading = total === null;
  const main = total ? (total.taxEnabled ? (total.net ?? total.gross) : total.gross) : 0;
  const mixed = !!total?.aggregate.hasMixedCurrency;
  const change = total?.change ?? null;

  // Reserve each line during loading and month changes. Longer translations can wrap.
  const body = (
    <>
      <p className="flex min-h-5 max-w-full items-center justify-center text-subheadline font-medium text-text-2">
        <FadeKey id={loading ? "none" : "caption"} inline className="flex min-w-0 items-center gap-1">
          {total && (
            <>
              <span className="text-balance">
                {t(total.taxEnabled ? "dashboard.total.caption.afterTax" : "dashboard.total.caption.beforeTax", monthName(year, month))}
              </span>
              {mixed && <Info className="size-4 shrink-0" aria-hidden />}
            </>
          )}
        </FadeKey>
      </p>
      <FadeKey id={loading ? "loading" : "amount"} className="flex h-[clamp(4rem,23vw,5.5rem)] w-full items-center justify-center">
        {!total ? (
          <PlaceholderBar width={200} height={56} className="rounded-lg" />
        ) : (
          <FittedNumber>
            <Money
              amount={main}
              currency={total.currency}
              className="text-[clamp(2.5rem,16vw,4.5rem)] leading-none font-medium tracking-tight text-text"
            />
          </FittedNumber>
        )}
      </FadeKey>
      <div className="flex min-h-7 max-w-full items-center justify-center pb-1 text-body text-balance text-text-2">
        <Subtitle total={total} main={main} />
      </div>
      <FadeKey id={change === null ? "none" : "badge"} className="flex min-h-8 max-w-full items-center justify-center">
        {change !== null && <ChangeBadge change={change} />}
      </FadeKey>
    </>
  );

  const className = "flex w-full min-w-0 flex-col items-center gap-1 py-3 text-center [@media(max-height:700px)]:py-1";
  if (!mixed || !total) return <section aria-label={t("tabs.home")} data-testid="home-total" className={className}>{body}</section>;
  return (
    <MixedCurrencyPopover entries={total.aggregate.secondary} aria-describedby={hintId} data-testid="home-total" className={cn(className, "pressable rounded-card hover:bg-surface/60")}>
      {body}
      <span id={hintId} className="sr-only">
        {t("dashboard.total.mixedCurrencyHint")}
      </span>
    </MixedCurrencyPopover>
  );
}

function Subtitle(props: { total: TotalFigures | null; main: number }) {
  const [kind, content] = subtitle(props);
  return <FadeKey id={kind}>{content}</FadeKey>;
}

function subtitle({ total, main }: { total: TotalFigures | null; main: number }): [string, ReactNode] {
  if (!total) return ["loading", <PlaceholderBar width={120} height={16} strong className="rounded-xs" />];
  if (total.shiftCount === 0) return ["empty", t("stats.hero.noShifts")];
  const earned = earnedSoFar(
    { gross: total.gross, net: total.net ?? total.gross, supplement: 0, completedGross: total.completedGross, completedNet: total.completedNet ?? total.completedGross },
    total.taxEnabled,
    total.plannedCount,
  );
  const hasFutureShifts = total.plannedCount > 0 && main !== (total.taxEnabled ? (total.completedNet ?? total.completedGross) : total.completedGross);
  if (earned !== null) {
    return [
      "earned",
      <span className="inline-flex flex-wrap items-baseline justify-center gap-1">
        <Money amount={earned} currency={total.currency} />
        <span>{t("dashboard.earnedToDate")}</span>
      </span>,
    ];
  }
  if (!hasFutureShifts && total.taxEnabled && total.gross > 0 && total.gross !== main) {
    return [
      "gross",
      <span className="inline-flex flex-wrap items-baseline justify-center gap-1">
        <Money amount={total.gross} currency={total.currency} />
        <span>{t("dashboard.beforeTax")}</span>
      </span>,
    ];
  }
  if (hasFutureShifts && total.plannedCount > 0) return ["count", <span className="tabular">{t("dashboard.plannedShiftCount", total.plannedCount)}</span>];
  if (total.shiftCount > 0) return ["count", <span className="tabular">{t("common.shiftCount", total.shiftCount)}</span>];
  return ["none", null];
}

/** "+17% vs previous month" on a green, red or grey pill (MonthlyEarningsChangeBadge). */
export function ChangeBadge({ change }: { change: number }) {
  const whole = wholePercent(change);
  const Icon = whole > 0 ? TrendingUp : whole < 0 ? TrendingDown : ChartLine;
  const tone = whole > 0 ? "bg-success/12 text-success" : whole < 0 ? "bg-danger/12 text-danger" : "bg-text-2/12 text-text-2";
  return (
    <span className={cn("tabular inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1.5 transition-colors", tone)}>
      <Icon className="size-3.5 shrink-0" strokeWidth={2.5} aria-hidden />
      <span className="text-footnote font-medium text-balance">{t("stats.change.vsPreviousMonth", percentText(whole))}</span>
    </span>
  );
}
