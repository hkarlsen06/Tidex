import { expect, mock, test } from "bun:test";

mock.module("@/i18n", () => ({ currentLanguage: () => "en", currentLocale: () => "en-GB", t: (key: string) => key }));
const { buildCsv } = await import("./csv");

const shift = { id: "s", date: "2026-01-05", jobName: "", startTime: "08:00", endTime: "16:00", hours: 8, baseWage: 1600, supplement: 0, total: 1600, type: 0 as const };
const dateCell = (locale: string) => buildCsv({ generatedAt: new Date(0), currency: "kr", shifts: [shift] }, locale).split("\n")[1].split(";")[0];

test("CSV dates are written as iOS writes them", () => {
  expect(dateCell("en-US")).toBe("1/5/2026");
  expect(dateCell("nb-NO")).toBe("5.1.2026");
});
