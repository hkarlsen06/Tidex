import { AnimateNumber } from "motion-plus/react";
import { currentLanguage } from "@/i18n";
import { cn } from "./cn";
import { currencyOption } from "./currency";
import { formatMoney } from "./format";
import { useRollingNumbers } from "./motion";

/**
 * A pay figure that rolls to its new value. Screen readers and copy get the formatted
 * text; reduced motion makes the change instant.
 */
export function Money({
  amount,
  currency,
  decimals = false,
  animate = true,
  className,
}: {
  amount: number;
  currency: string;
  decimals?: boolean;
  animate?: boolean;
  className?: string;
}) {
  const canRoll = useRollingNumbers(currentLanguage());
  const label = formatMoney(amount, currency, { decimals });
  if (!animate || !canRoll) return <span className={cn("tabular", className)}>{label}</span>;
  const { value, display } = currencyOption(currency);
  const digits = decimals ? 2 : 0;
  return (
    <span className={cn("tabular inline-flex", className)} role="text" aria-label={label}>
      <AnimateNumber
        aria-hidden
        locales={currentLanguage()}
        format={{ minimumFractionDigits: digits, maximumFractionDigits: digits, roundingMode: "halfEven" }}
        prefix={display === "prefix" ? value : undefined}
        suffix={display === "suffix" ? ` ${value}` : undefined}
        transition={{ y: { type: "spring", visualDuration: 0.8, bounce: 0, delay: 0.05 } }}
      >
        {amount}
      </AnimateNumber>
    </span>
  );
}
