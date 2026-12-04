import { currentLocale, currentLanguage, t } from "@/i18n";

/** The break, tax and payday settings a job's pay uses, in words (PayAssumptions). */
export type AssumptionInput = {
  breakEnabled: boolean;
  breakThresholdHours: number;
  breakDeductionMinutes: number;
  taxEnabled: boolean;
  taxPercentage: number;
  /** Null for a pay period with no fixed day of the month. */
  payrollDay: number | null;
};

const LAST_PAYROLL_DAY = 31;

/** 15 as "15th" in English and "15." elsewhere, like NumberFormatter's ordinal style. */
export function ordinal(day: number, language = currentLanguage(), locale = currentLocale()): string {
  if (language.split("-")[0] !== "en") return `${new Intl.NumberFormat(locale).format(day)}.`;
  const suffix = { one: "st", two: "nd", few: "rd", other: "th" }[new Intl.PluralRules("en", { type: "ordinal" }).select(day) as "one" | "two" | "few" | "other"] ?? "th";
  return `${day}${suffix}`;
}

export function payAssumptions(input: AssumptionInput): string {
  const locale = currentLocale();
  const clauses: string[] = [];
  if (input.breakEnabled) {
    const threshold = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(input.breakThresholdHours);
    clauses.push(t("dashboard.payAssumptions.break", input.breakDeductionMinutes, threshold));
  } else {
    clauses.push(t("dashboard.payAssumptions.noBreak"));
  }
  if (input.taxEnabled) {
    const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(input.taxPercentage / 100);
    clauses.push(t("dashboard.payAssumptions.tax", percent));
  } else {
    clauses.push(t("dashboard.payAssumptions.noTax"));
  }
  if (input.payrollDay !== null) {
    clauses.push(input.payrollDay >= LAST_PAYROLL_DAY ? t("dashboard.payAssumptions.paydayLast") : t("dashboard.payAssumptions.payday", ordinal(input.payrollDay)));
  }
  return t("dashboard.payAssumptions.summary", new Intl.ListFormat(locale, { type: "conjunction" }).format(clauses));
}
