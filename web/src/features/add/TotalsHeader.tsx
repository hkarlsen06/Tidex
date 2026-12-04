import { formatMoney, Money } from "@/ui";
import { t } from "@/i18n";
import type { AddPricing } from "./useAddData";

/** CalendarHeaderRow with the delta style: the month's total, and what the new shifts add to it. Keeps its height empty. */
export function TotalsHeader({ totals, currency }: { totals: AddPricing["totals"]; currency: string }) {
  const primary = totals && totals.primary > 0 ? totals.primary : null;
  return (
    <div className="flex min-h-9 items-baseline justify-between gap-3 px-1 pb-2" data-testid="add-totals">
      {primary !== null ? (
        <p className="text-headline text-text" aria-label={t("common.accessibility.totalAmount", formatMoney(primary, currency))}>
          <Money amount={primary} currency={currency} />
        </p>
      ) : (
        <p className="text-headline text-text" aria-hidden>
          —
        </p>
      )}
      {totals?.added != null && (
        <p className="flex items-baseline gap-1 text-footnote" data-testid="add-totals-added">
          <span className="text-success">
            +<Money amount={totals.added} currency={currency} />
          </span>
          <span className="text-text-3">{totals.afterTax ? t("dashboard.afterTax") : t("dashboard.beforeTax")}</span>
        </p>
      )}
    </div>
  );
}
