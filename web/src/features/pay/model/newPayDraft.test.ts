import { expect, mock, test } from "bun:test";
import { currencyOption, WAGE_TIERS } from "@/ui/currency";

// The i18n runtime loads its catalogs with a Vite-only import.
mock.module("@/i18n", () => ({ currentLanguage: () => "en", currentLocale: () => "en-GB", t: (key: string) => key }));
const { draftSettings, newPayDraft } = await import("./draft");

test("a new job's wage starts at its currency's default, so clicking through saves a wage in range", () => {
  for (const currency of ["kr", "€", "$", "¥", "₫"]) {
    const saved = draftSettings({ ...newPayDraft(currency), usePreset: false }, null).hourlyWage;
    expect(saved).toBe(WAGE_TIERS[currencyOption(currency).tier].defaultValue);
  }
  expect(newPayDraft("€").customWage).toBe(25);
});

test("a new job starts on a custom wage where agreements are offered, as on iOS", () => {
  const draft = newPayDraft("kr", true);
  expect(draft.canUseTariff).toBe(true);
  expect(draft.usePreset).toBe(false);
});
