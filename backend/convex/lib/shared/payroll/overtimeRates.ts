import type { OvertimeConfig } from "./types";

type RateConfig = Pick<OvertimeConfig, "baseRate" | "premiumBaseMultiplier">;

// Ports of OvertimeRates.hourlyPay and OvertimeRates.premiumBase (Settings/Pay/Models/OvertimeRates.swift).
// Neither rounds: callers format the amount.

/** What one overtime hour pays at `percent`, before supplements kept on top. */
export function overtimeHourlyPay(percent: number, wage: number, config: RateConfig): number {
  const base = config.baseRate ?? wage;
  return base + (base * (config.premiumBaseMultiplier ?? 1) * percent) / 100;
}

/** The rate the percentage is taken from, when an agreement makes it differ from the wage. */
export function overtimePremiumBase(wage: number, config: RateConfig): number | null {
  if (config.baseRate == null && (config.premiumBaseMultiplier ?? 1) === 1) return null;
  return (config.baseRate ?? wage) * (config.premiumBaseMultiplier ?? 1);
}
