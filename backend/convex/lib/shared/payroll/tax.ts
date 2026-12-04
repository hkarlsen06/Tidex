/** A flat tax rate as a payout applies it. Port of PayoutTaxSettings in the app's WageSnapshot.swift. */
export type PayoutTaxSettings = { enabled: boolean; percentage: number };

export const NO_TAX: PayoutTaxSettings = { enabled: false, percentage: 0 };

/** A saved percentage as tax uses it: within 0 to 100, and 0 when not a finite number. */
export function clampTaxPercentage(percentage: number): number {
  return Number.isFinite(percentage) ? Math.min(Math.max(percentage, 0), 100) : 0;
}

/** Half tax applies when the payout falls in the half-tax month. */
export function adjustPayoutTax(
  settings: PayoutTaxSettings,
  payoutMonth: number,
  halfTaxMonth: number | null,
): PayoutTaxSettings {
  const rate = clampTaxPercentage(settings.percentage);
  return {
    enabled: settings.enabled,
    percentage: settings.enabled ? (halfTaxMonth === payoutMonth ? rate / 2 : rate) : 0,
  };
}

export function netAmount(settings: PayoutTaxSettings, gross: number): number {
  return settings.enabled ? gross * (1 - settings.percentage / 100) : gross;
}

export function taxAmount(settings: PayoutTaxSettings, gross: number): number {
  return settings.enabled ? (gross * settings.percentage) / 100 : 0;
}

/** A job's own half-tax month wins, even when it has none. Without a job the account setting applies. */
export function resolveHalfTaxMonth(
  job: { half_tax_month?: number | null } | undefined,
  fallback: number | null,
): number | null {
  return job !== undefined ? (job.half_tax_month ?? null) : fallback;
}
