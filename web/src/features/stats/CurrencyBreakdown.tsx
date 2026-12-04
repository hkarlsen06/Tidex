import type { JobCurrencyAggregateEntry } from "@payroll";
import { t } from "@/i18n";
import { Sheet } from "@/ui";
import { money } from "./format";

/** Pay in the currencies other than the one on screen, one row per job, like iOS `MixedCurrencyBreakdownPopover`. */
export function CurrencyBreakdown({ entries, open, onOpenChange }: { entries: JobCurrencyAggregateEntry[]; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t("web.stats.otherCurrencies")} size="sm">
      <ul className="divide-y divide-separator" data-testid="currency-breakdown">
        {entries.map((entry) => (
          <li key={entry.key} className="flex items-start gap-3 py-2.5 text-subheadline">
            <span className="min-w-0 flex-1 text-text">{entry.jobName}</span>
            <span className="text-end text-text-2 tabular-nums">{money(entry.displayAmount, entry.currency)}</span>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
