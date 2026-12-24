import { describe, expect, test } from "bun:test";
import { exportFilename, fileNamePrefix, periodText, presetFor, presetRange, withEnd } from "./period";

describe("export file names", () => {
  const name = (from: string, to: string) => exportFilename({ from, to }, "pdf", "en-US", "Ola Nordmann");

  test("follow the span of the period", () => {
    expect(name("2026-01-01", "2026-12-31")).toBe("ola-nordmann_2026.pdf");
    expect(name("2026-01-01", "2026-01-31")).toBe("ola-nordmann_jan-2026.pdf");
    expect(name("2026-02-01", "2026-02-28")).toBe("ola-nordmann_feb-2026.pdf");
    expect(name("2026-01-01", "2026-01-15")).toBe("ola-nordmann_01-15jan-2026.pdf");
    expect(name("2026-01-01", "2026-02-15")).toBe("ola-nordmann_01jan-15feb-2026.pdf");
    expect(name("2025-12-01", "2026-01-31")).toBe("ola-nordmann_dec2025-jan2026.pdf");
    expect(name("2026-13-01", "nope")).toBe("ola-nordmann_export.pdf");
  });

  test("start with the name's letters and digits, else tidex", () => {
    expect(fileNamePrefix("Åse  Ærø/../Østby")).toBe("åse-ærø-østby");
    expect(fileNamePrefix("  ")).toBe("tidex");
  });
});

describe("periods", () => {
  test("the presets are calendar months and years, across a year end", () => {
    expect(presetRange("lastMonth", { year: 2026, month: 1 })).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(presetRange("currentMonth", { year: 2028, month: 2 })).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(presetRange("lastYear", { year: 2026, month: 5 })).toEqual({ from: "2025-01-01", to: "2025-12-31" });
    expect(presetFor({ from: "2026-04-01", to: "2026-04-30" }, { year: 2026, month: 5 })).toBe("lastMonth");
    expect(presetFor({ from: "2026-03-01", to: "2026-04-30" }, { year: 2026, month: 5 })).toBe("custom");
  });

  test("the PDF names a whole year or month, else both days", () => {
    expect(periodText({ from: "2026-01-01", to: "2026-12-31" }, "en-US")).toBe("2026");
    expect(periodText({ from: "2026-09-01", to: "2026-09-30" }, "en-US")).toBe("September 2026");
    expect(periodText({ from: "2026-09-02", to: "2026-10-15" }, "en-US")).toBe("Sep 2, 2026 – Oct 15, 2026");
  });
});

describe("the custom period's two dates", () => {
  const range = { from: "2026-03-10", to: "2026-03-20" };

  test("take a date that keeps the start on or before the end", () => {
    expect(withEnd(range, "from", "2026-03-20")).toEqual({ from: "2026-03-20", to: "2026-03-20" });
    expect(withEnd(range, "to", "2027-01-05")).toEqual({ from: "2026-03-10", to: "2027-01-05" });
  });

  test("stop at the other date instead of crossing it", () => {
    expect(withEnd(range, "from", "2026-04-01")).toEqual({ from: "2026-03-20", to: "2026-03-20" });
    expect(withEnd(range, "to", "2025-12-31")).toEqual({ from: "2026-03-10", to: "2026-03-10" });
  });

  test("are free while the other one is partly typed", () => {
    expect(withEnd(range, "from", null)).toEqual({ from: null, to: "2026-03-20" });
    expect(withEnd({ from: null, to: "2026-03-20" }, "to", "2020-01-01")).toEqual({ from: null, to: "2020-01-01" });
  });
});
