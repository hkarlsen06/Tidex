import { expect, test } from "bun:test";
import { shiftGrossPay, shiftNetPay } from "@payroll";
import type { PayrollRows } from "../data";
import { type ClockSession, instantAt } from "./session";
import { sessionSoFar } from "./soFar";

const OSLO = "Europe/Oslo";

const snapshot = (id: string, from: string | null, tax: number) => ({
  id,
  job_id: "job",
  from_date: from,
  hourly_wage: 200,
  tax_enabled: true,
  tax_percentage: tax,
  break_enabled: false,
  deleted_at: null,
});

// Paid on the 25th of the next month, with half tax in December.
const rows = {
  settings: null,
  jobs: [{ id: "job", is_default: true, currency: "kr", payroll_day: 25, half_tax_month: 12, deleted_at: null }],
  snapshots: [snapshot("base", null, 30), snapshot("raise", "2027-01-01", 40)],
} as unknown as PayrollRows;

// ClockSessionRulesTests.testClockSessionTaxIsItsPayoutDates checks the same three cases on iOS.
test.each([
  ["2026-10-20", 280],
  ["2026-11-20", 340],
  ["2026-12-20", 240],
])("a clock session on %s is taxed as its payout will be", (date, net) => {
  const startedAt = instantAt(date, "09:00", OSLO);
  const session: ClockSession = { id: "s1", userId: "u1", jobId: "job", startedAt, createdAt: startedAt };
  const soFar = sessionSoFar(session, rows, startedAt + 2 * 3_600_000, OSLO);
  expect(shiftGrossPay(soFar)).toBeCloseTo(400, 6);
  expect(shiftNetPay(soFar)).toBeCloseTo(net, 6);
});
