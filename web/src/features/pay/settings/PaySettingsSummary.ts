// Port of PaySettingsSummary in Components/PaySettingsSummaryRow.swift: the one-line text for each part of a snapshot.
import { currentLocale, t } from "@/i18n";
import type { WageSnapshotRow } from "@/data/reads";
import { normalizeOvertime, runtimeEnabledConfig } from "../model/overtime";
import type { OvertimeConfig } from "../model/types";
import type { StoredPayPeriod } from "../model/schedule";
import { supplementRates } from "../model/supplementRates";
import { effectiveValues, hourlyAmount, type PaySettingsContext } from "../model/timeline";
import { paydayText } from "../payout/format";
import { overtimePercent } from "../sections/overtimeText";

const numberFormat = (options: Intl.NumberFormatOptions) => new Intl.NumberFormat(currentLocale(), options);

/** "30 min", "5.5 hr": an abbreviated measurement with up to two decimals. */
export const duration = (value: number, unit: "hour" | "minute") =>
  numberFormat({ style: "unit", unit, unitDisplay: "short", minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value);

/** A percentage value such as 20 as "20 %" the way the locale writes it, up to two decimals. */
export const percentText = (value: number) => numberFormat({ style: "percent", minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value / 100);

/** "+50 %" for one percentage, "+50–100 %" for several (OvertimeRateText.percentRange). */
export function percentRange(values: readonly number[]): string {
  if (values.length === 0) return "";
  const low = Math.min(...values);
  const high = Math.max(...values);
  if (low === high) return overtimePercent(low);
  return `+${numberFormat({ minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(low)}–${overtimePercent(high).slice(1)}`;
}

/** "+50 % after 40 hr a week", with "or 9 hr a day" when the entry also counts days. */
export function overtimeRateText(config: OvertimeConfig): string {
  const percent = percentRange(config.rules.map((rule) => rule.percent));
  const week = duration(config.weeklyThresholdHours, "hour");
  if (config.dailyThresholdHours == null) return t("settings.pay.review.overtimeRate", percent, week);
  return t("settings.pay.review.overtimeRateDaily", percent, week, duration(config.dailyThresholdHours, "hour"));
}

export const isBiweekly = (period: StoredPayPeriod) => period.type === "biweekly";

/** The period's name, as the Pay period row shows it (extension PayPeriod.title). */
export function periodTitle(period: StoredPayPeriod): string {
  if (period.type === "biweekly") return t("settings.pay.period.biweekly");
  return period.startDay === 1 ? t("settings.pay.period.calendarMonth") : t("settings.pay.period.startsOn", paydayText(period.startDay));
}

export function paySettingsSummary(currency: string) {
  return {
    perHour: (amount: number) => hourlyAmount(amount, currency),
    hourlyWage: (snapshot: WageSnapshotRow) => hourlyAmount(snapshot.hourly_wage, currency),
    /** The level, and the fixed supplement the wage beside it includes. */
    wageSource(snapshot: WageSnapshotRow) {
      if (snapshot.wage_level == null) return t("settings.pay.current.customRate");
      const levelText = t("onboarding.wage.level", snapshot.wage_level);
      const addition = snapshot.tariff_type_id == null ? undefined : snapshot.wage_addition;
      if (addition == null || addition === 0) return levelText;
      const perHour = hourlyAmount(Math.abs(addition), currency);
      return addition > 0 ? t("settings.pay.current.wageWithAddition", levelText, perHour) : `${levelText} · −${perHour}`;
    },
    supplements: (snapshot: WageSnapshotRow) => t("settings.pay.review.rules", supplementRates(snapshot.supplements?.rules ?? []).length),
    overtime(snapshot: WageSnapshotRow) {
      const config = runtimeEnabledConfig(normalizeOvertime(snapshot.overtime));
      if (!config) return t("settings.pay.review.off");
      return overtimeRateText(config);
    },
    /** The break, which shifts get it and where in the shift it is taken, as the engine deducts it. */
    breaks(snapshot: WageSnapshotRow) {
      const value = effectiveValues(snapshot);
      if (!value.breakEnabled || value.breakMethod === "none") return t("settings.pay.review.off");
      const length = duration(value.breakDeductionMinutes, "minute");
      const threshold = duration(value.breakThresholdHours, "hour");
      switch (value.breakMethod) {
        case "fixed_offset":
          if (value.breakOffsetMinutes == null) return t("settings.pay.review.breakProportional", length, threshold);
          return t("settings.pay.review.breakFixedOffset", length, duration(value.breakOffsetMinutes / 60, "hour"), threshold);
        case "end_of_shift":
          return t("settings.pay.review.breakEndOfShift", length, threshold);
        case "base_only":
          return t("settings.pay.review.breakBaseOnly", length, threshold);
        default:
          return t("settings.pay.review.breakProportional", length, threshold);
      }
    },
    /** The break sentence on the break setup sheet. */
    breakSummary(snapshot: WageSnapshotRow) {
      return this.breaks(snapshot);
    },
    tax(snapshot: WageSnapshotRow) {
      const value = effectiveValues(snapshot);
      return value.taxEnabled ? percentText(value.taxPercentage) : t("settings.pay.review.off");
    },
    /** The tax rate the payout for the context's work date uses. */
    taxOn(context: PaySettingsContext) {
      const snapshot = context.taxSnapshot;
      if (!snapshot || !effectiveValues(snapshot).taxEnabled) return t("settings.pay.review.off");
      const rate = percentText(context.effectiveTaxPercentage);
      return context.appliesHalfTax ? t("settings.pay.review.taxRateHalf", rate) : rate;
    },
  };
}

export type PaySettingsSummary = ReturnType<typeof paySettingsSummary>;
