import { currentLocale } from "@/i18n";

// 2024-01-01 is a Monday, so day 1 (Monday) to 7 (Sunday) map to January 1 to 7.
const reference = (day: number) => Date.UTC(2024, 0, ((day - 1) % 7) + 1);

/** The weekday name in the app language, for day 1 (Monday) to 7 (Sunday). OnboardingWeekday.name. */
export const weekdayName = (day: number) =>
  new Intl.DateTimeFormat(currentLocale(), { weekday: "long", timeZone: "UTC" }).format(reference(day));

/** The one-letter weekday, OnboardingWeekday.initial. */
export const weekdayInitial = (day: number) =>
  new Intl.DateTimeFormat(currentLocale(), { weekday: "narrow", timeZone: "UTC" }).format(reference(day));
