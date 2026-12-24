import { expect, test } from "bun:test";
import { formatDay } from "./format";

test("dates stay Gregorian where the locale defaults to another calendar", () => {
  expect(formatDay("2026-01-05", "th-TH", { year: "numeric" })).toContain("2026");
  expect(formatDay("2026-01-05", "fa-IR", { year: "numeric" })).toContain("۲۰۲۶");
});
