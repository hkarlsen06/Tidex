import { Check, Keyboard } from "lucide-react";
import { useRef, useState } from "react";
import { currentLocale, t } from "@/i18n";
import { cn, currencyOption, formatMoney, Slider, WAGE_TIERS } from "@/ui";
import { roundedToCents, typedHourlyRate } from "./hourlyRate";

/** HourlyRateInputFormatter.display: up to two decimals, the app language's separators. */
const displayRate = (amount: number) =>
  new Intl.NumberFormat(currentLocale(), { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(roundedToCents(amount));

/**
 * The hourly wage slider of OnboardingRateSlider (.full style). The range follows the currency's
 * tier, and the rate can also be typed, which allows any amount from 0 to 10000.
 */
export function RateSlider({ value, onChange, currency }: { value: number; onChange(wage: number): void; currency: string }) {
  const { value: symbol, display, tier } = currencyOption(currency);
  const { min, max } = WAGE_TIERS[tier];
  const [typing, setTyping] = useState<string | null>(null);
  const keyboard = useRef<HTMLButtonElement>(null);
  const cancelled = useRef(false);
  const label = t("onboarding.slider.label");
  const amount = displayRate(value);
  const spoken = display === "prefix" ? `${symbol}${amount} ${t("common.perHour")}` : `${amount} ${symbol} ${t("common.perHour")}`;

  const startTyping = () => {
    cancelled.current = false;
    setTyping(amount);
  };
  const finishTyping = () => {
    if (typing !== null && !cancelled.current) {
      const parsed = typedHourlyRate(typing);
      if (parsed !== null) onChange(parsed);
    }
    setTyping(null);
  };

  const symbolText = <span className="text-body font-medium text-text-2">{symbol}</span>;
  const valueStyle = "h-11 w-[8ch] rounded-md px-1 text-center text-title2 font-semibold tabular";
  const rate =
    typing === null ? (
      <button
        type="button"
        onClick={startTyping}
        aria-label={`${label}, ${spoken}`}
        className={cn(valueStyle, "press-control bg-surface text-link shadow-subtle hover:shadow-card")}
      >
        {amount}
      </button>
    ) : (
      <input
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        inputMode="decimal"
        enterKeyHint="done"
        autoComplete="off"
        aria-label={label}
        value={typing}
        onChange={(e) => setTyping(e.target.value)}
        onBlur={finishTyping}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === "Escape") {
            e.preventDefault();
            if (e.key === "Escape") cancelled.current = true;
            keyboard.current?.focus({ preventScroll: true });
          }
        }}
        className={cn(valueStyle, "bg-surface text-text outline-2 -outline-offset-2 outline-focus")}
      />
    );

  return (
    <div className="flex flex-col gap-2 rounded-lg bg-surface-2 p-4">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          {display === "prefix" && symbolText}
          {rate}
          {display === "suffix" && symbolText}
          <span className="text-footnote text-text-2">{t("common.perHour")}</span>
        </div>
        <button
          type="button"
          ref={keyboard}
          onPointerDown={(event) => {
            // Keep focus on the input until the click, so blurring it cannot turn Done back into Type it mid-press.
            if (typing !== null) event.preventDefault();
          }}
          onClick={typing === null ? startTyping : finishTyping}
          data-testid="wage.type-rate"
          className="press-control ms-auto -me-2 inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 text-subheadline font-medium text-link hover:bg-surface"
        >
          {typing === null ? <Keyboard className="size-4 shrink-0" aria-hidden /> : <Check className="size-4 shrink-0" aria-hidden />}
          <span className="grid *:[grid-area:1/1]">
            <span className={typing !== null ? "invisible" : undefined}>{t("onboarding.wage.typeRate")}</span>
            <span className={typing === null ? "invisible" : undefined}>{t("common.done")}</span>
          </span>
        </button>
      </div>
      <Slider
        min={min}
        max={max}
        step={1}
        value={Math.min(Math.max(value, min), max)}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
        aria-valuetext={spoken}
      />
      <div className="flex justify-between gap-2 text-footnote tabular text-text-2">
        <span>{formatMoney(min, currency)}</span>
        <span>{formatMoney(max, currency)}</span>
      </div>
    </div>
  );
}
