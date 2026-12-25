import { expect, test } from "bun:test";
import { sanitizeAmount } from "./amount";

test("a pasted amount keeps its value whatever separators it uses", () => {
  expect(sanitizeAmount("۱۲۵٫۵")).toBe("125.5");
  expect(sanitizeAmount("1,234.50")).toBe("1234.50");
  expect(sanitizeAmount("-1.234.567,89")).toBe("-1234567,89");
  expect(sanitizeAmount("1 234,50 kr")).toBe("1234,50");
});

test("a second separator typed by mistake changes nothing", () => {
  expect(sanitizeAmount("12.5.")).toBe("12.5");
  expect(sanitizeAmount("12.5,")).toBe("12.5");
});
