import { ChevronDown, ChevronLeft } from "lucide-react";
import { type HTMLMotionProps, motion, useIsPresent } from "motion/react";
import { type ReactNode, type Ref, useEffect, useId, useRef, useState } from "react";
import { CurrencyOptions } from "@/features/pay/settings/CurrencyPickerSheet";
import { t } from "@/i18n";
import { Button, cn, currencyOption, Sheet } from "@/ui";
import type { ButtonProps } from "@/ui/Button";

/** A text button in the link colour, such as Skip or Log in: it dims while pressed. */
export const linkButton =
  "min-h-11 rounded-full px-3 text-subheadline font-semibold text-link transition-opacity duration-100 enabled:hover:underline enabled:active:opacity-50 disabled:opacity-50";

/** OnboardingButton: the full-width capsule, 54 pt tall. */
export function OnboardingButton({ className, variant = "primary", ...props }: ButtonProps) {
  return <Button block variant={variant} className={cn("min-h-[54px] text-headline", className)} {...props} />;
}

/** Stop the previous step accepting input while it fades away. */
export function OnboardingStage(props: HTMLMotionProps<"div"> & { ref?: Ref<HTMLDivElement> }) {
  const present = useIsPresent();
  return <motion.div {...props} inert={!present} />;
}

/** How long the picked row shows its check before the sheet closes. */
const PICKED_MS = 150;

/** The currencies in their groups; choosing one closes the sheet (OnboardingCurrencyPickerSheet). */
function CurrencyPickerSheet({ open, value, onSelect, onClose }: { open: boolean; value: string; onSelect(currency: string): void; onClose(): void }) {
  // The check moves to the picked row first, so the sheet closes showing the new choice.
  const closing = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(closing.current), [open]);
  const title = t("onboarding.currency.title");
  const choose = (currency: string) => {
    onSelect(currency);
    window.clearTimeout(closing.current);
    closing.current = window.setTimeout(onClose, PICKED_MS);
  };
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={title} size="sm">
      <CurrencyOptions title={title} value={value} onSelect={choose} />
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
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        aria-label={`${t("onboarding.currency.title")}, ${option.label}`}
        data-testid="onboarding.currency"
        className="pressable glass-floating group inline-flex min-h-11 items-center gap-1 rounded-full px-4 text-body font-medium text-text-2 hover:text-link aria-expanded:text-link"
      >
        {option.value}
        <ChevronDown className="size-4 shrink-0 text-text-3 transition-transform motion-safe:group-aria-expanded:rotate-180" aria-hidden />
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
      <span id={`${id}-label`} className="label-inset-lg text-subheadline font-medium text-text-2">
        {t("onboarding.currency.label")}
      </span>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        aria-labelledby={`${id}-label ${id}-value`}
        data-testid="onboarding.currency-field"
        className="group flex min-h-12 items-center justify-between gap-2 rounded-lg border border-border bg-surface-2 px-4 py-2 text-start text-body font-medium text-text transition-colors hover:border-text-3 active:bg-surface aria-expanded:border-focus"
      >
        <span id={`${id}-value`}>{currencyOption(value).label}</span>
        <ChevronDown className="size-4 shrink-0 text-text-3 transition-transform motion-safe:group-aria-expanded:rotate-180" aria-hidden />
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
      className="-ms-3.5 inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-body text-link transition-opacity duration-100 enabled:hover:underline enabled:active:opacity-50 disabled:opacity-50"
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
      {step && <p className="text-footnote font-medium tabular-nums text-text-3">{step}</p>}
      <h1 className="text-title font-bold text-balance wrap-anywhere text-text">{title}</h1>
      {subtitle && <p className="text-body text-pretty text-text-2">{subtitle}</p>}
    </header>
  );
}
