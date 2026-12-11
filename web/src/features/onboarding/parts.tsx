import { Check, ChevronDown, ChevronLeft } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { t } from "@/i18n";
import { Button, cn, CURRENCY_GROUPS, currencyOption, Sheet } from "@/ui";
import type { ButtonProps } from "@/ui/Button";

/** A text button in the link colour, such as Skip or Log in: it dims while pressed. */
export const linkButton =
  "min-h-11 rounded-full px-3 text-subheadline font-semibold text-link transition-opacity duration-100 hover:opacity-80 active:opacity-50 disabled:opacity-40";

/** OnboardingButton: the full-width capsule, 54 pt tall. */
export function OnboardingButton({ className, variant = "primary", ...props }: ButtonProps) {
  return <Button block variant={variant} className={cn("min-h-[54px] text-headline", className)} {...props} />;
}

/** How long the picked row shows its check before the sheet closes. */
const PICKED_MS = 150;

/** The currencies in their groups; choosing one closes the sheet (OnboardingCurrencyPickerSheet). */
function CurrencyPickerSheet({ open, value, onSelect, onClose }: { open: boolean; value: string; onSelect(currency: string): void; onClose(): void }) {
  // The check moves to the picked row first, so the sheet closes showing the new choice.
  const closing = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(closing.current), []);
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={t("onboarding.currency.title")} size="sm">
      <div role="radiogroup" aria-label={t("onboarding.currency.title")} className="flex flex-col gap-4 pt-2">
        {CURRENCY_GROUPS.map((group) => (
          <section key={group.label}>
            <h3 className="px-4 pb-1.5 text-footnote font-semibold text-text-3 uppercase">{t(group.label)}</h3>
            <div className="grouped-separators overflow-hidden rounded-lg bg-surface">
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
                      window.clearTimeout(closing.current);
                      closing.current = window.setTimeout(onClose, PICKED_MS);
                    }}
                    className={cn(
                      "flex min-h-12 w-full items-center gap-3 px-4 py-2 text-start text-body text-text transition-colors hover:bg-surface-2/60 active:bg-surface-2 focus-visible:-outline-offset-2",
                      selected && "bg-brand/10 font-semibold",
                    )}
                  >
                    <span className="min-w-0 flex-1">{option.label}</span>
                    {selected && <Check className="size-5 shrink-0 animate-pop-in text-link" aria-hidden />}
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

/** OnboardingCurrencyCapsuleSelector: the symbol in a capsule that opens the picker. */
export function CurrencyCapsule({ value, onChange }: { value: string; onChange(currency: string): void }) {
  const [open, setOpen] = useState(false);
  const option = currencyOption(value);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`${t("onboarding.currency.title")}, ${option.label}`}
        data-testid="onboarding.currency"
        className="pressable glass-floating inline-flex min-h-11 items-center gap-1 rounded-full px-4 text-body font-medium text-text-2"
      >
        {option.value}
        <ChevronDown className="size-4 text-text-3" aria-hidden />
      </button>
      <CurrencyPickerSheet open={open} value={value} onSelect={onChange} onClose={() => setOpen(false)} />
    </>
  );
}

/** CurrencySelector (form variant): a label above a full-width field showing the currency's name. */
export function CurrencyField({ value, onChange }: { value: string; onChange(currency: string): void }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <span id={`${id}-label`} className="text-subheadline font-medium text-text-2">
        {t("onboarding.currency.label")}
      </span>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-labelledby={`${id}-label ${id}-value`}
        data-testid="onboarding.currency-field"
        className="flex min-h-12 items-center justify-between gap-2 rounded-lg border border-border bg-surface-2 px-4 text-body font-medium text-text transition-colors hover:border-text-3"
      >
        <span id={`${id}-value`}>{currencyOption(value).label}</span>
        <ChevronDown className="size-4 text-text-3" aria-hidden />
      </button>
      <CurrencyPickerSheet open={open} value={value} onSelect={onChange} onClose={() => setOpen(false)} />
    </div>
  );
}

/** The negative margin puts the chevron's ink, not its padded box, on the content edge. */
export function BackButton({ onClick, disabled }: { onClick(): void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="-ms-3.5 inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-body text-link transition-opacity duration-100 hover:opacity-80 active:opacity-50 disabled:opacity-40"
    >
      <ChevronLeft className="size-5 rtl:-scale-x-100" aria-hidden />
      {t("common.back")}
    </button>
  );
}

/** A screen's step line, title and subtitle (onboardingPostAuthStep, tidexScreenTitle). */
export function ScreenHeader({ step, title, subtitle }: { step?: string; title: string; subtitle?: ReactNode }) {
  return (
    <header className="flex flex-col gap-2 text-center">
      {step && <p className="text-footnote text-text-3">{step}</p>}
      <h1 className="text-title font-bold text-text">{title}</h1>
      {subtitle && <p className="text-body text-text-2">{subtitle}</p>}
    </header>
  );
}
