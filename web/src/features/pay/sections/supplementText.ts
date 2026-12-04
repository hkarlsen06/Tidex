import { t } from "@/i18n";
import { currencyOption } from "@/ui/currency";
import { weekdayInitial, weekdayName } from "../model/weekdays";
import type { SupplementRuleDraft } from "../model/types";

const sameList = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((n, i) => n === b[i]);
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** OnboardingSupplementRule.daysDescription (initials) or spokenDaysDescription (full names). */
export function describeDays(days: readonly number[], spoken = false): string {
  const sorted = [...days].sort((a, b) => a - b);
  if (sorted.length === 0) return "";
  if (sameList(sorted, range(1, 5))) return t("onboarding.supplements.weekdaysLong");
  if (sameList(sorted, [6, 7])) return t("onboarding.supplements.weekendLong");
  if (sameList(sorted, range(1, 7))) return t("onboarding.supplements.allDaysLong");
  return sorted.map(spoken ? weekdayName : weekdayInitial).join(", ");
}

/** The days of a tariff rule, which may number Sunday as 0 (formatDays in WageSupplementsEditorSection). */
export function describeTariffDays(days: readonly number[]): string {
  const sorted = [...days].sort((a, b) => a - b);
  if (sameList(sorted, range(1, 5))) return t("days.weekdays");
  if (sameList(sorted, [6, 7]) || sameList(sorted, [0, 6])) return t("days.weekend");
  if (sameList(sorted, range(1, 7)) || sameList(sorted, range(0, 6))) return t("days.allDays");
  const names = [t("days.short.sun"), t("days.short.mon"), t("days.short.tue"), t("days.short.wed"), t("days.short.thu"), t("days.short.fri"), t("days.short.sat")];
  return sorted.map((day) => names[day % 7]).join(", ");
}

export const describeTimes = (rule: Pick<SupplementRuleDraft, "fromTime" | "toTime">) => `${rule.fromTime} - ${rule.toTime}`;

const numberFormat = (locale: string) => new Intl.NumberFormat(locale, { minimumFractionDigits: 0, maximumFractionDigits: 2 });

/** OnboardingSupplementRule.valueDescription: "+22 kr/hr", "+$5/hr" or "+50%". */
export function describeValue(type: "fixed" | "percent", value: number, currency: string, locale: string): string {
  const formatted = numberFormat(locale).format(value);
  if (type === "percent") return `+${formatted}%`;
  const { value: symbol, display } = currencyOption(currency);
  const amount = display === "prefix" ? `${symbol}${formatted}` : `${formatted} ${symbol}`;
  return `+${amount}${t("common.perHour.short")}`;
}

/** What a screen reader says to name a rule, including whether it is paid on top. */
export function ruleSummary(rule: SupplementRuleDraft, addsOnTop: boolean): string {
  const summary = `${describeDays(rule.days, true)}, ${describeTimes(rule)}`;
  return addsOnTop ? `${summary}, ${t("supplements.addOnTop.tag")}` : summary;
}
