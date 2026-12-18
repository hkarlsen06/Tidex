import { endTimeText } from "@/features/shifts/time";
import { t } from "@/i18n";
import { currencyOption } from "@/ui/currency";
import { weekdayInitial, weekdayName } from "../model/weekdays";
import { isHolidayCalendar, type SupplementRate } from "../model/supplementRates";

const sameList = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((n, i) => n === b[i]);
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

export function describeDays(days: readonly number[], initials = false): string {
  const sorted = [...new Set(days.map((day) => (day === 0 ? 7 : day)))].sort((a, b) => a - b);
  if (sameList(sorted, range(1, 5))) return t("onboarding.supplements.weekdaysLong");
  if (sameList(sorted, [6, 7])) return t("onboarding.supplements.weekendLong");
  if (sameList(sorted, range(1, 7))) return t("onboarding.supplements.allDaysLong");
  return sorted.map(initials ? weekdayInitial : weekdayName).join(", ");
}

export function supplementTitle({ kind, rule }: SupplementRate): string {
  if (kind === "holidayShift") return t("settings.pay.editor.overtime.publicHolidays");
  if (kind === "holidayEve") return t("settings.pay.supplements.holidayEves");
  const dates = rule.dates ?? rule.shiftStartDates;
  if (!dates) return describeDays(rule.days);
  return isHolidayCalendar(dates) ? t("settings.pay.editor.overtime.publicHolidays") : t("settings.pay.supplements.dates");
}

export function supplementSubtitle({ kind, rule }: SupplementRate): string {
  if (kind === "holidayShift") return t("settings.pay.supplements.wholeShift");
  if (kind === "holidayEve") return t("settings.pay.supplements.fromTime", rule.from);
  if (rule.shiftStartBefore && rule.from === "00:00" && rule.to === "24:00") return t("settings.pay.supplements.startBefore", rule.shiftStartBefore);
  return `${rule.from}–${endTimeText(rule.to)}`;
}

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
export function ruleSummary(rate: SupplementRate, addsOnTop: boolean): string {
  const summary = `${supplementTitle(rate)}, ${supplementSubtitle(rate)}`;
  return addsOnTop ? `${summary}, ${t("supplements.addOnTop.tag")}` : summary;
}
