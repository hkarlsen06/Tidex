import { describe, expect, test } from "bun:test";
import { parseHourlyRate, typedHourlyRate } from "./hourlyRate";

describe("parseHourlyRate", () => {
  test.each([
    ["200", 200],
    ["184,54", 184.54],
    ["184.54", 184.54],
    ["1 234,5", 1234.5],
    ["1 234,50", 1234.5],
    ["1,234.50", 1234.5],
    ["1.234,50", 1234.5],
    ["1,234", 1234],
    ["1.500", 1500],
    ["1,5", 1.5],
    ["1,234,567", 1234567],
    ["  250  ", 250],
    ["۲۰۰", 200],
    ["١٨٤٫٥٠", 184.5],
    ["١٬٢٣٤٫٥٠٠", 1234.5],
  ])("%s reads as %d", (text, expected) => {
    expect(parseHourlyRate(text)).toBe(expected);
  });

  test.each(["", "   ", "abc", "1.2.3", "12kr", "--5"])("%p is not a rate", (text) => {
    expect(parseHourlyRate(text)).toBeNull();
  });
});

describe("typedHourlyRate", () => {
  test("clamps to 0-10000 and rounds to cents", () => {
    expect(typedHourlyRate("12345")).toBe(10000);
    expect(typedHourlyRate("-20")).toBe(0);
    expect(typedHourlyRate("184,5449")).toBe(184.54);
    expect(typedHourlyRate("nope")).toBeNull();
  });
});
