import { previousYearMonth } from "@payroll";
import { ArrowDownRight, ArrowUpRight, Info, Minus } from "lucide-react";
import { AnimateNumber } from "motion-plus/react";
import { type ReactNode, useRef } from "react";
import { currentLanguage, currentLocale, t, tx } from "@/i18n";
import { cn, currencyOption, formatAmount, Money, Skeleton } from "@/ui";
import { FittedNumber } from "@/ui/FittedNumber";
import { useRollingNumbers } from "@/ui/motion";
import { Collapse } from "@/ui/Collapse";
import { MixedCurrencyPopover } from "@/features/home/MixedCurrencyPopover";
import { count, hours, money, monthName, percentText, roundHalfAway } from "./format";
import { sentenceCase } from "@/ui/format";
import type { Hero as HeroData, Metrics } from "./lattice";
import { FadeText, fadeHidden } from "./parts";

/** How the hero's numbers roll to a new value, the same as Money's. */
const ROLL = { y: { type: "spring", visualDuration: 0.8, bounce: 0, delay: 0.05 } } as const;

/** The period's pay with its caption, qualifier and change, and the metric strip under it. */
export function Hero({ hero, metrics, currency }: { hero: HeroData; metrics: Metrics; currency: string }) {
  const isEmpty = hero.qualifier.kind === "noShifts";
  const periodName = hero.period.kind === "month" ? monthName(hero.period.month, hero.period.showsYear) : String(hero.period.year);
  const previousName = hero.period.kind === "month" ? monthName(previousYearMonth(hero.period.month)) : String(hero.period.year - 1);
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
  const change = hero.change.kind !== "noPreviousPay" && (
    <span className={cn("whitespace-nowrap font-semibold", gain ? "text-success" : "text-text-2")}>
      <ChangeIcon className="me-1 inline-block size-3.5 align-[-0.1em]" aria-hidden />
      {percentText(hero.change.value)}
    </span>
  );
  const accessibleSummary = `${caption}, ${money(hero.amount, currency)}, ${qualifierText}${hasOther ? `, ${chipText}` : ""}`;
  // A change line that goes away fades out with its last words instead of the next period's.
  const shownChange = useRef<{ id: string; node: ReactNode }>({ id: "", node: null });
  if (hasChange) {
    shownChange.current = {
      id: `${hero.change.kind}:${whole}:${previousName}`,
      node: hero.change.kind === "percent"
        ? tx("stats.hero.change", change, previousName)
        : tx("stats.hero.changeSameTime", change, previousName),
    };
  }

  return (
    <section className="pt-4 sm:pt-6" data-testid="stats-hero">
      <div className="flex flex-col items-center text-center">
        <p className="sr-only" data-testid="stats-hero-summary">{accessibleSummary}</p>
        <p aria-hidden className="mb-2 text-subheadline font-medium text-text-2">
          <FadeText id={caption}>{caption}</FadeText>
        </p>
        <HeroAmount amount={hero.amount} currency={currency} muted={isEmpty} />
        <p aria-hidden className="mt-2 flex min-h-[1.35em] flex-wrap items-center justify-center gap-x-2 text-subheadline text-balance text-text-2 tabular-nums" data-testid="stats-qualifier">
          <FadeText id={qualifierText}>{qualifier}</FadeText>
        </p>
        {/* The chip comes and goes with the job filter, so the lines under it slide instead of jumping. */}
        <Collapse open={hasOther} className="flow-root">
          {hasOther && (
            <MixedCurrencyPopover
              entries={hero.breakdown}
              aria-label={`${t("stats.currencyBreakdown.show")}: ${chipText}`}
              className="press-control -mb-2 mt-1 inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full px-3 text-subheadline font-medium text-balance tabular-nums wrap-anywhere text-link hover:bg-brand/10 active:bg-brand/15"
              data-testid="stats-currency-chip"
            >
              {chipText}
              <Info className="size-4 shrink-0" aria-hidden />
            </MixedCurrencyPopover>
          )}
        </Collapse>
        <p
          aria-hidden={!hasChange}
          className={cn("mt-2 flex min-h-[1.35em] items-center justify-center text-subheadline text-text-2 tabular-nums", fadeHidden(!hasChange))}
          data-testid="stats-change"
        >
          <FadeText id={shownChange.current.id} className="text-balance">{shownChange.current.node}</FadeText>
        </p>
      </div>
      <MetricStrip data={{ metrics, currency, isEmpty }} />
    </section>
  );
}

/** The amount in the screen's currency: a muted, smaller symbol beside the rolling number. */
function HeroAmount({ amount, currency, muted }: { amount: number; currency: string; muted: boolean }) {
  const canRoll = useRollingNumbers(currentLanguage());
  const { value, display } = currencyOption(currency);
  const unit = <span className="text-[0.45em] font-medium text-text-3">{value}</span>;
  return (
    <p
      aria-hidden
      className={cn(
        "tabular flex w-full items-center text-[clamp(2.75rem,15vw,4.5rem)] leading-none font-medium tracking-tight transition-colors",
        muted ? "text-text-3" : "text-text",
      )}
      data-testid="stats-amount"
    >
      <FittedNumber className="h-[1.3em]">
        <span className="inline-flex items-baseline gap-[0.15em]">
          {display === "prefix" && unit}
          {!canRoll ? formatAmount(amount) : (
            <AnimateNumber locales={currentLanguage()} format={{ maximumFractionDigits: 0, roundingMode: "halfEven" }} transition={ROLL}>
              {amount}
            </AnimateNumber>
          )}
          {display === "suffix" && unit}
        </span>
      </FittedNumber>
    </p>
  );
}

/** The loading and filled strips use the same rows, including at large text sizes. */
export function MetricStrip({ data }: { data?: { metrics: Metrics; currency: string; isEmpty: boolean } }) {
  const metrics = data?.metrics;
  const rows = [
    { label: t("stats.hours"), value: metrics && <RollingCount value={metrics.hours} text={hours(metrics.hours)} fractionDigits={1} /> },
    { label: t("stats.shifts"), value: metrics && <RollingCount value={metrics.shifts} text={count(metrics.shifts)} fractionDigits={0} /> },
    {
      label: sentenceCase(t("common.perHour")),
      value: data && (data.metrics.perHour === null ? "–" : <Money amount={data.metrics.perHour} currency={data.currency} />),
    },
  ];
  return (
    <div className="@container/metrics mt-6 w-full sm:mt-8">
      <dl
        aria-hidden={!data || undefined}
        className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.25fr)] gap-2 text-center sm:grid-cols-3 sm:gap-4 @max-[16.5rem]/metrics:grid-cols-1 @max-[16.5rem]/metrics:text-start"
        data-testid={data ? "stats-metrics" : undefined}
      >
        {rows.map(({ label, value }, index) => (
          <div
            key={index}
            className="flex min-w-0 flex-col-reverse justify-end gap-0.5 @max-[16.5rem]/metrics:flex-row @max-[16.5rem]/metrics:items-center @max-[16.5rem]/metrics:justify-between @max-[16.5rem]/metrics:gap-3"
          >
            <dt className="text-footnote text-balance wrap-break-word text-text-3">
              {data ? label : <div className="grid h-[1.35em] place-items-center"><Skeleton className="h-3 w-10" /></div>}
            </dt>
            <dd className={cn("min-w-0 text-title2 font-semibold tabular-nums transition-colors @max-[16.5rem]/metrics:max-w-[56%]", data?.isEmpty ? "text-text-3" : "text-text")}>
              {data ? <FittedNumber>{value}</FittedNumber> : <div className="grid h-7 place-items-center"><Skeleton className="h-5 w-12" /></div>}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** A count that rolls to its new value like the pay beside it (numericText on iOS). Screen readers get `text`. */
function RollingCount({ value, text, fractionDigits }: { value: number; text: string; fractionDigits: number }) {
  if (!useRollingNumbers(currentLocale())) return <span className="tabular">{text}</span>;
  return (
    <span className="tabular inline-flex" role="text" aria-label={text}>
      <AnimateNumber aria-hidden locales={currentLocale()} format={{ maximumFractionDigits: fractionDigits, roundingMode: "halfEven" }} transition={ROLL}>
        {value}
      </AnimateNumber>
    </span>
  );
}
