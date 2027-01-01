import { AnimatePresence, motion } from "motion/react";
import { formatMoney, Money } from "@/ui";
import { fade } from "@/ui/motion";
import { t } from "@/i18n";
import type { AddPricing } from "./useAddData";

const appear = { initial: { opacity: 0 }, animate: { opacity: 1, transition: fade.in }, exit: { opacity: 0, transition: fade.out } };

/** CalendarHeaderRow with the delta style: the month's total, and what the new shifts add to it. Keeps its height empty. */
export function TotalsHeader({ totals, currency }: { totals: AddPricing["totals"]; currency: string }) {
  const primary = totals && totals.primary > 0 ? totals.primary : null;
  return (
    <div className="relative flex min-h-9 flex-wrap items-baseline justify-between gap-x-2 gap-y-1 label-inset-lg pb-2" data-testid="add-totals">
      {/* The dash and the total crossfade in place; a total that changes rolls to its new value. */}
      <AnimatePresence initial={false} mode="popLayout">
        {primary !== null ? (
          <motion.p key="total" {...appear} className="text-headline text-text" aria-label={t("common.accessibility.totalAmount", formatMoney(primary, currency))}>
            <Money amount={primary} currency={currency} />
          </motion.p>
        ) : (
          <motion.p key="empty" {...appear} className="text-headline text-text" aria-hidden>
            —
          </motion.p>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {totals?.added != null && (
          <motion.p key="added" {...appear} className="ms-auto flex flex-wrap items-baseline justify-end gap-x-1 text-footnote" data-testid="add-totals-added">
            <span className="text-success">
              +<Money amount={totals.added} currency={currency} />
            </span>
            <span className="text-text-3">{totals.afterTax ? t("dashboard.afterTax") : t("dashboard.beforeTax")}</span>
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}
