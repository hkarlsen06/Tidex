import { Check } from "lucide-react";
import { useState } from "react";
import { t } from "@/i18n";
import { cn } from "@/ui/cn";
import { CURRENCY_GROUPS, currencyOption } from "@/ui/currency";
import { radioFocus } from "@/ui/radioNavigation";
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
  const title = t("settings.pay.global.currencyTitle");
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={title}>
      <CurrencyOptions
        title={title}
        value={value}
        onSelect={(next) => {
          onSelect(next);
          onClose();
        }}
      />
    </Sheet>
  );
}

export function CurrencyOptions({ title, value, onSelect }: Pick<CurrencyPickerSheetProps, "value" | "onSelect"> & { title: string }) {
  const [focused, setFocused] = useState<string>();
  const tabStop = focused ?? currencyOption(value).value;
  return (
    <div role="radiogroup" aria-label={title} onKeyDown={radioFocus} className="flex flex-col gap-4 pt-2">
      {CURRENCY_GROUPS.map((group) => (
        <section key={group.label}>
          <h3 className="px-4 pb-1.5 text-footnote font-medium text-text-2 uppercase">{t(group.label)}</h3>
          <div className="grouped-separators overflow-hidden rounded-lg bg-surface">
            {group.options.map((option) => {
              const selected = option.value === value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  tabIndex={option.value === tabStop ? 0 : -1}
                  onFocus={() => setFocused(option.value)}
                  onClick={() => onSelect(option.value)}
                  className="flex min-h-12 w-full items-center gap-3 px-4 py-2 text-start text-body text-text row-interactive aria-checked:bg-brand/10"
                >
                  <span className="min-w-0 flex-1 wrap-anywhere">{option.label}</span>
                  <Check className={cn("size-5 shrink-0 text-link transition-opacity", !selected && "opacity-0")} aria-hidden />
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
