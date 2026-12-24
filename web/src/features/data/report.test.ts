import { expect, test } from "bun:test";
import type { PayJobRow, PayrollInput, PayShiftRow, PaySnapshotRow } from "@payroll";
import { buildShiftReport, totalsByCurrency } from "./report";

// 200 an hour: a shift from 08:00 to 16:00 is 7.5 paid hours, 1500.
const NOW = new Date("2026-11-12T10:00:00Z");
const ZONE = "Europe/Oslo";
const NOVEMBER = { from: "2026-11-01", to: "2026-11-30" };
const job = (id: string, extra: Partial<PayJobRow> = {}): PayJobRow => ({ id, name: id, currency: "kr", is_default: false, sort_order: 0, ...extra });
const snapshot = (jobId: string): PaySnapshotRow => ({
  id: `snap-${jobId}`,
  job_id: jobId,
  hourly_wage: 200,
  supplements: { rules: [] },
  overtime: { enabled: false, weeklyThresholdHours: 37.5, rules: [] },
  tax_enabled: false,
  tax_percentage: 0,
});
const shift = (id: string, jobId: string | null, date: string): PayShiftRow => ({ id, job_id: jobId, shift_date: date, start_time: "08:00", end_time: "16:00" });

/** Job a is the default and paid in kr, job b is paid in dollars. */
const payroll = (shifts: PayShiftRow[]): PayrollInput => ({
  settings: { currency: "€", payroll_day: 15 },
  jobs: [job("a", { is_default: true }), job("b", { currency: "$" })],
  snapshots: [snapshot("a"), snapshot("b")],
  shifts,
  recurring: [],
});

test("each shift has its job's currency, and one without a job has the default job's", () => {
  const report = buildShiftReport(payroll([shift("1", "a", "2026-11-03"), shift("2", "b", "2026-11-04"), shift("3", null, "2026-11-05")]), NOVEMBER, NOW, ZONE);
  expect(report.currency).toBe("kr");
  expect(report.shifts.map((s) => s.currency)).toEqual(["kr", "$", "kr"]);
});

test("the totals keep currencies apart, the main currency first", () => {
  const report = buildShiftReport(
    payroll([shift("1", "b", "2026-11-02"), shift("2", "a", "2026-11-03"), shift("3", "b", "2026-11-04"), shift("4", null, "2026-11-05")]),
    NOVEMBER,
    NOW,
    ZONE,
  );
  expect(totalsByCurrency(report)).toEqual([
    { currency: "kr", hours: 15, base: 3000, supplement: 0, total: 3000 },
    { currency: "$", hours: 15, base: 3000, supplement: 0, total: 3000 },
  ]);
});

test("a report with one currency has one total, and an empty one a zero total in the main currency", () => {
  const one = buildShiftReport(payroll([shift("1", "a", "2026-11-03"), shift("2", "a", "2026-11-04")]), NOVEMBER, NOW, ZONE);
  expect(totalsByCurrency(one)).toEqual([{ currency: "kr", hours: 15, base: 3000, supplement: 0, total: 3000 }]);
  const empty = buildShiftReport(payroll([]), NOVEMBER, NOW, ZONE);
  expect(totalsByCurrency(empty)).toEqual([{ currency: empty.currency, hours: 0, base: 0, supplement: 0, total: 0 }]);
});

test("a report for one job has the shifts that job's Stats page counts, in the job's currency", () => {
  // B's shift on 3 November runs an hour longer than A's, so A's is the one that counts that day.
  const input = payroll([
    shift("1", "a", "2026-11-03"),
    { ...shift("2", "b", "2026-11-03"), end_time: "17:00" },
    shift("3", "b", "2026-11-04"),
    shift("4", null, "2026-11-05"),
  ]);
  const of = (jobId: string | null) => buildShiftReport(input, NOVEMBER, NOW, ZONE, jobId);

  expect(of(null).shifts.map((s) => s.id)).toEqual(["1", "3", "4"]);
  expect(of("b").currency).toBe("$");
  expect(of("b").shifts.map((s) => s.id)).toEqual(["3"]);
  // A is the default job, so the shift without a job is its.
  expect(of("a").currency).toBe("kr");
  expect(of("a").shifts.map((s) => s.id)).toEqual(["1", "4"]);
});
