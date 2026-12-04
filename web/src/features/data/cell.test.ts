import { expect, test } from "bun:test";
import { escapeCell } from "./cell";

test("text a spreadsheet would run as a formula stays text", () => {
  expect(escapeCell('=HYPERLINK("https://evil.example","Pay")')).toBe(`"'=HYPERLINK(""https://evil.example"",""Pay"")"`);
  expect(escapeCell("+47 Café")).toBe("'+47 Café");
  expect(escapeCell("-cmd|' /C calc'!A0")).toBe("'-cmd|' /C calc'!A0");
  expect(escapeCell("@SUM(A1:A9)")).toBe("'@SUM(A1:A9)");
  expect(escapeCell("\t=1+1")).toBe("'\t=1+1");
  expect(escapeCell("\r=1+1")).toBe(`"'\r=1+1"`);
});

test("amounts and ordinary text keep their value", () => {
  expect(escapeCell("-12.50")).toBe("-12.50");
  expect(escapeCell("1250.00")).toBe("1250.00");
  expect(escapeCell("Harbor Café")).toBe("Harbor Café");
  expect(escapeCell("Kafé; bar")).toBe(`"Kafé; bar"`);
});
