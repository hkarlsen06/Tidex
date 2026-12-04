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
  return (
    <div className="mb-2 flex min-h-7 flex-wrap items-baseline justify-between gap-x-3 px-1" data-testid="month-header">
      {primary !== null ? (
        <Money amount={primary} currency={totals.currency} className="text-headline font-semibold text-text" />
      ) : (
        <span className="text-headline font-semibold text-text" aria-hidden>
          —
        </span>
      )}
      {secondary !== null && (
        <span className="flex items-baseline gap-1 text-footnote" data-testid="month-header-secondary">
          {style === "selection" && totals.selectionCount !== null && (
            <span className="text-text-3" aria-label={t("common.accessibility.selectedCount", totals.selectionCount)}>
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
    </div>
  );
}
