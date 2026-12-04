import { Check } from "lucide-react";
import { t } from "@/i18n";
import { cn } from "@/ui/cn";
import { CURRENCY_GROUPS } from "@/ui/currency";
import { Sheet } from "@/ui/Sheet";

export type CurrencyPickerSheetProps = {
  open: boolean;
  /** The selected currency symbol, such as "kr". */
  value: string;
  onSelect: (currency: string) => void;
  onClose: () => void;
};

/** The currencies in their groups, one chosen (CurrencyPickerSheet in GlobalPaySettingsCard.swift). Choosing one closes the sheet. */
export function CurrencyPickerSheet({ open, value, onSelect, onClose }: CurrencyPickerSheetProps) {
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={t("settings.pay.global.currencyTitle")}>
      <div role="radiogroup" aria-label={t("settings.pay.global.currencyTitle")} className="flex flex-col gap-4 pt-2">
        {CURRENCY_GROUPS.map((group) => (
          <section key={group.label}>
            <h3 className="px-4 pb-1.5 text-footnote font-semibold text-text-3 uppercase">{t(group.label)}</h3>
            <div className="divide-y divide-separator overflow-hidden rounded-lg bg-surface">
              {group.options.map((option) => {
                const selected = option.value === value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => {
                      onSelect(option.value);
                      onClose();
                    }}
                    className={cn(
                      "flex min-h-12 w-full items-center gap-3 px-4 py-2 text-start text-body text-text transition-colors hover:bg-surface-2/60 active:bg-surface-2 focus-visible:-outline-offset-2",
                      selected && "bg-brand/10 font-semibold",
                    )}
                  >
                    <span className="min-w-0 flex-1">{option.label}</span>
                    {selected && <Check className="size-5 shrink-0 text-link" aria-hidden />}
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </Sheet>
  );
}
