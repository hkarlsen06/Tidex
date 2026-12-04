import { Keyboard } from "lucide-react";
import { useRef, useState } from "react";
import { currentLocale, t } from "@/i18n";
import { cn, currencyOption, formatMoney, WAGE_TIERS } from "@/ui";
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
  const rate =
    typing === null ? (
      <button
        type="button"
        onClick={startTyping}
        aria-label={`${label}, ${spoken}`}
        className="tabular rounded-sm bg-brand/10 px-1 py-0.5 text-title2 font-semibold text-link"
      >
        {amount}
      </button>
    ) : (
      <input
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        inputMode="decimal"
        autoComplete="off"
        aria-label={label}
        value={typing}
        onChange={(e) => setTyping(e.target.value)}
        onBlur={finishTyping}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            cancelled.current = true;
            e.currentTarget.blur();
          }
        }}
        className="tabular w-28 rounded-sm border-2 border-brand bg-brand/15 px-1 py-0.5 text-title2 font-semibold text-link outline-none"
      />
    );

  return (
    <div className="flex flex-col gap-2">
      <span className="text-subheadline font-medium text-text-2">{t("onboarding.personalize.wage.label")}</span>
      <div className="flex flex-col gap-4 rounded-lg bg-surface-2 p-4">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          {display === "prefix" && symbolText}
          {rate}
          {display === "suffix" && symbolText}
          <span className="text-subheadline text-text-3">{t("common.perHour")}</span>
          {typing === null && (
            <button
              type="button"
              onClick={startTyping}
              data-testid="wage.type-rate"
              className={cn("ms-auto inline-flex min-h-11 items-center gap-1.5 rounded-full bg-brand/10 px-3 text-subheadline text-link")}
            >
              <Keyboard className="size-4" aria-hidden />
              {t("onboarding.wage.typeRate")}
            </button>
          )}
        </div>
        <input
          type="range"
          min={min}
          max={max}
          step={1}
          value={Math.min(Math.max(value, min), max)}
          onChange={(e) => onChange(Number(e.target.value))}
          aria-label={label}
          aria-valuetext={spoken}
          className="h-11 w-full accent-brand"
        />
        <div className="flex justify-between text-caption text-text-3">
          <span>{formatMoney(min, currency)}</span>
          <span>{formatMoney(max, currency)}</span>
        </div>
      </div>
      <p className="text-footnote text-text-3">{t("onboarding.personalize.wage.helper")}</p>
    </div>
  );
}
