import { expect, mock, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

mock.module("@/i18n", () => ({ currentLanguage: () => "en", currentLocale: () => "en-GB", t: (key: string) => key }));
const { jsPDF } = await import("jspdf");
const { registerFonts } = await import("./pdf");
const { englishLabel, englishLocale, OTHER_CURRENCY, PDF_LABELS, printsIn } = await import("./pdfLanguage");

const font = (weight: string) => readFileSync(new URL(`./fonts/Inter-${weight}.ttf`, import.meta.url)).toString("latin1");
const hasGlyph = registerFonts(new jsPDF(), { regular: font("Regular"), semibold: font("SemiBold"), bold: font("Bold") });

const catalogs = new URL("../../i18n/generated/", import.meta.url);
const catalog = (language: string): Record<string, string> => JSON.parse(readFileSync(new URL(`${language}.json`, catalogs), "utf8"));
const languages = readdirSync(catalogs).flatMap((file) => (file.endsWith(".json") ? [file.slice(0, -5)] : []));

test("the report is in the person's language wherever the fonts can print it", () => {
  const english = catalog("en");
  const inEnglish = languages.filter((language) => {
    const own = catalog(language);
    return !printsIn(hasGlyph, [...PDF_LABELS, OTHER_CURRENCY].map((key) => own[key] ?? english[key]), language);
  });
  // A language missing from this list by mistake prints blank labels; one added by mistake loses its translation.
  expect(inEnglish.sort()).toEqual(["ar", "bn", "fa", "he", "hi", "ja", "ko", "ta", "th", "ur", "zh-Hans", "zh-Hant"]);
});

test("the English report prints whole in the regions that get it", () => {
  const labels = PDF_LABELS.map(englishLabel);
  for (const locale of ["ar", "ar-EG", "ar-SA", "bn-BD", "fa-IR", "he-IL", "hi-IN", "ja-JP", "ko-KR", "ta-IN", "th-TH", "ur-PK", "zh-Hans-CN", "zh-Hant-TW"]) {
    expect(printsIn(hasGlyph, labels, englishLocale(locale))).toBe(true);
  }
});
