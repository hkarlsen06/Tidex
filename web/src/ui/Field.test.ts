import { expect, mock, test } from "bun:test";

mock.module("@/i18n", () => ({ currentLanguage: () => "en", currentLocale: () => "en-GB", t: (key: string) => key }));
const { parseDecimal } = await import("./Field");

test("reads the digits a number field shows in Persian, Bengali and Arabic", () => {
  for (const locale of ["fa", "bn", "ar-EG"]) {
    const shown = new Intl.NumberFormat(locale, { useGrouping: false }).format(1234567890.5);
    expect(parseDecimal(shown)).toBe(1234567890.5);
  }
  expect(parseDecimal("۳۰")).toBe(30);
  expect(parseDecimal("১২.৫")).toBe(12.5);
  expect(parseDecimal("٧٫٢٥")).toBe(7.25);
});
