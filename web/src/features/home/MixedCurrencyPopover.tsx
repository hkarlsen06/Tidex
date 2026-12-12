import type { JobCurrencyAggregateEntry } from "@payroll";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { type ComponentProps, type ReactNode, useState } from "react";
import { cn, formatMoney } from "@/ui";

/** The totals in the month's other currencies, never converted (MixedCurrencyBreakdownPopover). */
export function MixedCurrencyBreakdown({ entries }: { entries: readonly JobCurrencyAggregateEntry[] }) {
  return (
    <ul className="flex flex-col gap-2" data-testid="currency-breakdown">
      {entries.map((entry, i) => (
        <li key={entry.key} className={cn("flex items-start gap-3 text-subheadline", i > 0 && "border-t border-separator pt-2")}>
          <span className="min-w-0 flex-1 wrap-anywhere text-text">{entry.jobName}</span>
          <span className="max-w-[60%] text-end tabular-nums wrap-anywhere text-text-2">{formatMoney(entry.displayAmount, entry.currency)}</span>
        </li>
      ))}
    </ul>
  );
}

/** The anchored popover Home and Stats both open from their currency hint. */
export function MixedCurrencyPopover({
  entries,
  children,
  ...trigger
}: { entries: readonly JobCurrencyAggregateEntry[]; children: ReactNode } & Omit<ComponentProps<typeof PopoverTrigger>, "children">) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger {...trigger}>{children}</PopoverTrigger>
      <PopoverContent
        side="bottom"
        sideOffset={4}
        className="glass-floating z-50 max-h-[260px] w-[min(280px,calc(100vw-2rem))] min-w-0 overflow-y-auto overscroll-contain rounded-lg p-4"
      >
        <MixedCurrencyBreakdown entries={entries} />
      </PopoverContent>
    </Popover>
  );
}
