import { currentLanguage } from "@/i18n";
import { currencyOption } from "./currency";

const formatters = new Map<string, Intl.NumberFormat>();

/**
 * Number formatter for amounts, like FormatterCache.numberFormatter on iOS: the app
 * language's grouping, half-even rounding, 0 or 2 decimals.
 */
export function amountFormatter(decimals = false): Intl.NumberFormat {
  const language = currentLanguage();
  const key = `${language}.${decimals}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    const digits = decimals ? 2 : 0;
    formatter = new Intl.NumberFormat(language, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
      roundingMode: "halfEven",
    });
    formatters.set(key, formatter);
  }
  return formatter;
}

/** An amount without the currency symbol (CurrencyConfig.formatPlain). */
export const formatAmount = (amount: number, options: { decimals?: boolean } = {}) =>
  amountFormatter(options.decimals).format(amount);

/** An amount with the job's currency symbol before or after it (CurrencyConfig.format). */
export function formatMoney(amount: number, currency: string, options: { decimals?: boolean } = {}): string {
  const { value, display } = currencyOption(currency);
  const number = formatAmount(amount, options);
  return display === "prefix" ? `${value}${number}` : `${number} ${value}`;
}

/** An hourly rate: with øre when it has them, such as 18,50 kr, and whole otherwise (CurrencyConfig.formatRate). */
export const formatRate = (rate: number, currency: string) =>
  formatMoney(rate, currency, { decimals: Math.round(rate * 100) / 100 !== Math.round(rate) });

/** The empty placeholder that keeps the symbol in place (CurrencyConfig.formatEmpty). */
export function formatEmptyMoney(currency: string): string {
  const { value, display } = currencyOption(currency);
  return display === "prefix" ? `${value}---` : `--- ${value}`;
}
