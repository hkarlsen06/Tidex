import { expect, mock, test } from "bun:test";

mock.module("@/i18n", () => ({ currentLanguage: () => "en", currentLocale: () => "en-GB", t: (key: string) => key }));
const { buildCsv } = await import("./csv");

const shift = { id: "s", date: "2026-01-05", jobName: "", startTime: "08:00", endTime: "16:00", hours: 8, baseWage: 1600, supplement: 0, total: 1600, currency: "kr", type: 0 as const };
const dateCell = (locale: string) => buildCsv({ generatedAt: new Date(0), currency: "kr", shifts: [shift] }, locale).split("\n")[1].split(";")[0];

test("CSV dates are written as iOS writes them", () => {
  expect(dateCell("en-US")).toBe("1/5/2026");
  expect(dateCell("nb-NO")).toBe("5.1.2026");
});

test("the currency is the last column, and each currency has its own sum row", () => {
  const paid = (id: string, total: number, currency: string) => ({ ...shift, id, baseWage: total, total, currency });
  const csv = buildCsv({ generatedAt: new Date(0), currency: "kr", shifts: [paid("a", 1200, "kr"), paid("b", 90, "$"), paid("c", 800, "kr")] }, "en-GB");
  const rows = csv.trimEnd().split("\n").map((row) => row.split(";"));

  // Header, three shifts, then one sum row per currency.
  expect(rows).toHaveLength(6);
  expect(new Set(rows.map((row) => row.length))).toEqual(new Set([10]));
  expect(rows[0].slice(8)).toEqual(["data.export.table.total", "settings.pay.global.currency"]);
  expect(rows.slice(1, 4).map((row) => row[9])).toEqual(["kr", "$", "kr"]);
  expect(rows[4].slice(5)).toEqual(["16.00", "2000.00", "0.00", "2000.00", "kr"]);
  expect(rows[5].slice(5)).toEqual(["8.00", "90.00", "0.00", "90.00", "$"]);
});

test("a locale that writes numbers with a comma gets a comma", () => {
  const rows = buildCsv({ generatedAt: new Date(0), currency: "kr", shifts: [{ ...shift, total: 1600.5 }] }, "nb-NO").split("\n");
  expect(rows[1].split(";").slice(5, 9)).toEqual(["8,00", "1600,00", "0,00", "1600,50"]);
});

test("a file in one currency ends with one sum row", () => {
  const rows = buildCsv({ generatedAt: new Date(0), currency: "kr", shifts: [shift, { ...shift, id: "t" }] }, "en-GB").trimEnd().split("\n");
  expect(rows).toHaveLength(4);
  expect(rows[3].split(";").slice(5)).toEqual(["16.00", "3200.00", "0.00", "3200.00", "kr"]);
});
