import { ArrowDownRight, ArrowUpRight, Info, Minus } from "lucide-react";
import { AnimateNumber } from "motion-plus/react";
import { useState } from "react";
import { currentLanguage, t, tx } from "@/i18n";
import { cn, currencyOption, Money } from "@/ui";
import { CurrencyBreakdown } from "./CurrencyBreakdown";
import { count, hours, money, monthName, percentText, roundHalfAway, sentenceCase } from "./format";
import type { Hero as HeroData, Metrics } from "./lattice";
import { previousMonthOf } from "./lattice";

/** The period's pay with its caption, qualifier and change, and the metric strip under it. */
export function Hero({ hero, metrics, currency }: { hero: HeroData; metrics: Metrics; currency: string }) {
  const [breakdownOpen, setBreakdownOpen] = useState(false);
  const isEmpty = hero.qualifier.kind === "noShifts";
  const periodName = hero.period.kind === "month" ? monthName(hero.period.month, hero.period.showsYear) : String(hero.period.year);
  const previousName = hero.period.kind === "month" ? monthName(previousMonthOf(hero.period.month)) : String(hero.period.year - 1);
  const caption = sentenceCase(t(hero.isAfterTax ? "stats.hero.captionAfterTax" : "stats.hero.captionBeforeTax", periodName));
  const hasOther = hero.otherCurrencies.kind !== "absent";
  const chipText =
    hero.otherCurrencies.kind === "one"
      ? t("stats.hero.otherCurrency", money(hero.otherCurrencies.amount, hero.otherCurrencies.currency))
      : hero.otherCurrencies.kind === "several"
        ? t("stats.hero.otherCurrencies", hero.otherCurrencies.count)
        : "";

  const taxQualifier =
    hero.qualifier.kind === "noShifts" ? (
      <span className="text-text-3">{t(hero.qualifier.isAhead ? "stats.hero.nothingPlanned" : "stats.hero.noShifts")}</span>
    ) : hero.qualifier.kind === "untaxed" ? (
      t("stats.hero.untaxed")
    ) : (
      <span className="[&_strong]:font-semibold [&_strong]:text-text">{tx("stats.hero.taxedYear", money(hero.qualifier.gross, currency))}</span>
    );
  const qualifier =
    hero.earnedSoFar === null ? (
      taxQualifier
    ) : (
      <>
        <span className="[&_strong]:font-semibold [&_strong]:text-text">{tx("stats.hero.soFar", money(hero.earnedSoFar, currency))}</span>
        {hero.qualifier.kind === "taxed" && <> · {taxQualifier}</>}
      </>
    );
  const qualifierText = hero.earnedSoFar === null ? plainQualifier() : `${t("stats.hero.soFar", money(hero.earnedSoFar, currency))}${hero.qualifier.kind === "taxed" ? ` · ${plainQualifier()}` : ""}`;

  function plainQualifier() {
    if (hero.qualifier.kind === "noShifts") return t(hero.qualifier.isAhead ? "stats.hero.nothingPlanned" : "stats.hero.noShifts");
    if (hero.qualifier.kind === "untaxed") return t("stats.hero.untaxed");
    return t("stats.hero.taxedYear", money(hero.qualifier.gross, currency));
  }

  const whole = hero.change.kind === "noPreviousPay" ? null : roundHalfAway(hero.change.value);
  const hasChange = !isEmpty && whole !== null;
  const gain = whole !== null && whole > 0;
  const ChangeIcon = whole === null || whole === 0 ? Minus : whole > 0 ? ArrowUpRight : ArrowDownRight;
  const changeNode =
    hero.change.kind === "percent"
      ? tx("stats.hero.change", percentText(hero.change.value), previousName)
      : hero.change.kind === "percentSameTime"
        ? tx("stats.hero.changeSameTime", percentText(hero.change.value), previousName)
        : null;
  const accessibleSummary = `${caption}, ${money(hero.amount, currency)}, ${qualifierText}${hasOther ? `, ${chipText}` : ""}`;

  return (
    <section className="pt-6" data-testid="stats-hero">
      <div className="flex flex-col items-center text-center">
        <p className="sr-only" data-testid="stats-hero-summary">{accessibleSummary}</p>
        <p aria-hidden className="mb-2 text-subheadline font-medium text-text-2">
          {caption}
        </p>
        <HeroAmount amount={hero.amount} currency={currency} muted={isEmpty} />
        <p aria-hidden className="mt-2 flex min-h-[1.35em] flex-wrap items-center justify-center gap-x-2 text-subheadline text-text-2 tabular-nums" data-testid="stats-qualifier">
          <span>{qualifier}</span>
        </p>
        {hasOther && (
          <button
            type="button"
            onClick={() => setBreakdownOpen(true)}
            aria-label={`${t("stats.currencyBreakdown.show")}: ${chipText}`}
            aria-haspopup="dialog"
            className="-mb-2 mt-1 inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-subheadline font-medium text-link tabular-nums"
            data-testid="stats-currency-chip"
          >
            {chipText}
            <Info className="size-4" aria-hidden />
          </button>
        )}
        <p
          aria-hidden={!hasChange}
          className={cn("mt-2 flex min-h-[1.35em] items-center justify-center gap-1 text-subheadline text-text-2 tabular-nums", !hasChange && "invisible")}
          data-testid="stats-change"
        >
          <ChangeIcon className={cn("size-3.5", gain ? "text-success" : "text-text-2")} aria-hidden />
          <span className={cn("[&_strong]:font-semibold", gain ? "[&_strong]:text-success" : "[&_strong]:text-text-2")}>{changeNode}</span>
        </p>
      </div>
      <MetricStrip metrics={metrics} currency={currency} isEmpty={isEmpty} />
      <CurrencyBreakdown entries={hero.breakdown} open={breakdownOpen} onOpenChange={setBreakdownOpen} />
    </section>
  );
}

/** The amount in the screen's currency: a muted, smaller symbol beside the rolling number. */
function HeroAmount({ amount, currency, muted }: { amount: number; currency: string; muted: boolean }) {
  const { value, display } = currencyOption(currency);
  const unit = <span className="text-[0.45em] font-medium text-text-3">{value}</span>;
  return (
    <p aria-hidden className={cn("tabular inline-flex items-baseline gap-[0.15em] whitespace-nowrap text-[clamp(2.75rem,15vw,4.5rem)] leading-none font-medium", muted ? "text-text-3" : "text-text")} data-testid="stats-amount">
      {display === "prefix" && unit}
      <AnimateNumber
        locales={currentLanguage()}
        format={{ maximumFractionDigits: 0, roundingMode: "halfEven" }}
        transition={{ y: { type: "spring", visualDuration: 0.4, bounce: 0.15 } }}
      >
        {amount}
      </AnimateNumber>
      {display === "suffix" && unit}
    </p>
  );
}

function MetricStrip({ metrics, currency, isEmpty }: { metrics: Metrics; currency: string; isEmpty: boolean }) {
  const valueClass = cn("text-title2 font-semibold tabular-nums", isEmpty ? "text-text-3" : "text-text");
  return (
    <dl className="mt-10 grid grid-cols-3 gap-4 text-center" data-testid="stats-metrics">
      <div className="flex flex-col-reverse">
        <dd className={valueClass}>{hours(metrics.hours)}</dd>
        <dt className="text-footnote text-text-3">{t("stats.hours")}</dt>
      </div>
      <div className="flex flex-col-reverse">
        <dd className={valueClass}>{count(metrics.shifts)}</dd>
        <dt className="text-footnote text-text-3">{t("stats.shifts")}</dt>
      </div>
      <div className="flex flex-col-reverse">
        <dd className={valueClass}>
          {metrics.perHour === null ? "–" : <Money amount={metrics.perHour} currency={currency} />}
        </dd>
        <dt className="text-footnote text-text-3">{sentenceCase(t("common.perHour"))}</dt>
      </div>
    </dl>
  );
}
