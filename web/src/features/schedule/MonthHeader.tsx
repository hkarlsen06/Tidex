import { useId, useRef } from "react";
import { MixedCurrencyPopover } from "@/features/home/MixedCurrencyPopover";
import { t } from "@/i18n";
import { cn, Money } from "@/ui";
import type { HeaderTotals } from "./headerTotals";

/**
 * CalendarHeaderRow: the month's pay on the leading side, and opposite it the before-tax pay,
 * the selection's total or what a copy adds. The row keeps its height whatever it shows, so
 * selecting days never moves the calendar.
 */
export function MonthHeader({ totals }: { totals: HeaderTotals }) {
  const { primary, secondary, style } = totals;
  const hintId = useId();
  // A side that starts or stops showing a figure, or shows another kind, fades in, though not on the first render.
  const fades = useChangedOnce(`${primary === null}:${secondary === null ? null : style}`) && "animate-fade-in";
  const className = "mb-2 flex min-h-7 w-full flex-wrap items-baseline justify-between gap-x-3 text-start";
  const content = (
    <>
      {primary !== null ? (
        <Money key="amount" amount={primary} currency={totals.currency} className={cn("text-headline font-semibold text-text", fades)} />
      ) : (
        <span key="none" className={cn("text-headline font-semibold text-text", fades)} aria-hidden>
          —
        </span>
      )}
      {secondary !== null && (
        <span key={style} className={cn("flex items-baseline gap-1 text-footnote", fades)} data-testid="month-header-secondary">
          {style === "selection" && totals.selectionCount !== null && (
            <span className="text-text-3 tabular-nums" aria-label={t("common.accessibility.selectedCount", totals.selectionCount)}>
              ({totals.selectionCount})
            </span>
          )}
          {style === "delta" ? (
            <>
              <span className="text-success">
                +<Money amount={secondary} currency={totals.secondaryCurrency} />
              </span>
              <span className="text-text-3">{totals.primaryIsAfterTax ? t("dashboard.afterTax") : t("dashboard.beforeTax")}</span>
            </>
          ) : (
            <>
              <Money amount={secondary} currency={totals.secondaryCurrency} className={cn(style === "selection" ? "text-link" : "text-text-3")} />
              {style === "detail" && <span className="text-text-3">{t("dashboard.beforeTax")}</span>}
            </>
          )}
        </span>
      )}
    </>
  );
  if (totals.breakdown.length === 0) {
    return (
      <div className={className} data-testid="month-header">
        {content}
      </div>
    );
  }
  // Tapping the header lists the other currencies, which are never converted (toggleMixedCurrencyBreakdown).
  return (
    <MixedCurrencyPopover
      entries={totals.breakdown}
      aria-describedby={hintId}
      className={cn(className, "rounded-sm")}
      data-testid="month-header"
    >
      {content}
      <span id={hintId} className="sr-only">
        {t("shifts.accessibility.currencyBreakdownHint")}
      </span>
    </MixedCurrencyPopover>
  );
}

/** Whether `value` has differed from its first value at any point, for content that animates only once something changed. */
function useChangedOnce(value: string) {
  const first = useRef(value);
  const changed = useRef(false);
  if (value !== first.current) changed.current = true;
  return changed.current;
}
