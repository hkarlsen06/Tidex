import { earnedSoFar, type JobCurrencyAggregateEntry } from "@payroll";
import { ChartLine, Info, TrendingDown, TrendingUp } from "lucide-react";
import { type ReactNode, useId } from "react";
import { t } from "@/i18n";
import { cn, Money } from "@/ui";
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
  const dashes = loading || main === 0;
  const mixed = !!total?.aggregate.hasMixedCurrency;
  const change = total?.change ?? null;

  // The rows keep fixed heights, as on iOS, so a month without pay doesn't move the cards below.
  // A row that turns into a placeholder or back fades in; the amounts roll.
  const body = (
    <>
      <p className="flex h-5 items-center justify-center text-subheadline font-medium text-text-2">
        <FadeKey id={dashes ? "none" : "caption"} inline className="flex min-w-0 items-center gap-1">
          {!dashes && total && (
            <>
              <span className="truncate">
                {t(total.taxEnabled ? "dashboard.total.caption.afterTax" : "dashboard.total.caption.beforeTax", monthName(year, month))}
              </span>
              {mixed && <Info className="size-4 shrink-0" aria-hidden />}
            </>
          )}
        </FadeKey>
      </p>
      <FadeKey id={dashes ? "dashes" : "amount"} className="flex h-[5.5rem] max-w-full items-center justify-center">
        {dashes || !total ? (
          <PlaceholderBar width={200} height={56} className="rounded-lg" />
        ) : (
          <Money
            amount={main}
            currency={total.currency}
            className="max-w-full truncate text-[clamp(2.5rem,15vw,4.5rem)] leading-none font-medium tracking-tight text-text"
          />
        )}
      </FadeKey>
      <div className="flex h-8 items-center justify-center pb-2 text-body text-text-2">
        <Subtitle total={total} main={main} dashes={dashes} />
      </div>
      <FadeKey id={change === null ? "none" : "badge"} className="flex h-8 items-center justify-center">
        {change !== null && <ChangeBadge change={change} />}
      </FadeKey>
    </>
  );

  const className = "flex w-full flex-col items-center gap-1 pt-5 pb-4 text-center";
  if (!mixed || !total) return <section aria-label={t("tabs.home")} data-testid="home-total" className={className}>{body}</section>;
  return (
    <MixedCurrencyPopover entries={total.aggregate.secondary} aria-describedby={hintId} data-testid="home-total" className={cn(className, "rounded-card")}>
      {body}
      <span id={hintId} className="sr-only">
        {t("dashboard.total.mixedCurrencyHint")}
      </span>
    </MixedCurrencyPopover>
  );
}

function Subtitle(props: { total: TotalFigures | null; main: number; dashes: boolean }) {
  const [kind, content] = subtitle(props);
  return <FadeKey id={kind}>{content}</FadeKey>;
}

function subtitle({ total, main, dashes }: { total: TotalFigures | null; main: number; dashes: boolean }): [string, ReactNode] {
  if (!total || dashes) return dashes ? ["dashes", <PlaceholderBar width={120} height={16} strong className="rounded-xs" />] : ["none", null];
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
    <span className={cn("inline-flex items-center gap-2 rounded-full px-2 py-1.5 transition-colors", tone)}>
      <Icon className="size-3.5 shrink-0" strokeWidth={2.5} aria-hidden />
      <span className="truncate text-footnote font-medium">{t("stats.change.vsPreviousMonth", percentText(whole))}</span>
    </span>
  );
}
