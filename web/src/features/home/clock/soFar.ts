import {
  computeShift,
  makePayrollContext,
  type PricedShift,
  PRESET_SUPPLEMENT_RULES,
  snapshotForDate,
  snapshotsForJob,
  toWageSnapshot,
} from "@payroll";
import type { PayrollRows } from "../data";
import { type ClockSession, sessionShiftSoFar, minuteAligned, timeString } from "./session";

// ClockSessionRules.shiftSoFar: a running shift priced from its start to now. Like iOS it prices
// the one shift on its own, without weekly overtime, conflicts or the payout date's tax.

const ZERO = {
  durationHours: 0,
  paidHours: 0,
  basePay: 0,
  supplementPay: 0,
  gross: 0,
  wagePeriods: [],
  originalWagePeriods: [],
  breakAudit: { method: "none" as const, thresholdHours: 0, deductedHours: 0, source: "none" as const },
  overtimeApplied: false,
  overtimeMinutes: 0,
};

function context(rows: PayrollRows) {
  return makePayrollContext(
    rows.settings,
    rows.snapshots.filter((s) => s.deleted_at == null).map(toWageSnapshot),
    rows.jobs.filter((j) => j.deleted_at == null),
  );
}

type Row = {
  id: string;
  job_id: string | null;
  shift_date: string;
  start_time: string;
  end_time: string;
  custom_supplements?: PricedShift["shift"]["custom_supplements"];
  custom_pause_windows?: PricedShift["shift"]["custom_pause_windows"];
};

function price(row: Row, rows: PayrollRows) {
  const ctx = context(rows);
  const jobId = row.job_id ?? ctx.defaultJobId;
  const snapshot = snapshotForDate(row.shift_date, snapshotsForJob(jobId, ctx));
  // Equal start and end would read as a 24-hour shift, so the first minute earns nothing.
  const computed =
    row.start_time === row.end_time
      ? { ...ZERO, id: row.id }
      : computeShift(
          {
            id: row.id,
            user_id: "",
            job_id: row.job_id,
            shift_date: row.shift_date,
            start_time: row.start_time,
            end_time: row.end_time,
            custom_supplements: row.custom_supplements ?? null,
            custom_pause_windows: row.custom_pause_windows ?? null,
          },
          {},
          PRESET_SUPPLEMENT_RULES,
          snapshot,
          null,
        );
  return { jobId, snapshot, computed };
}

/** The clock session as a shift priced to `now`, taxed at its wage snapshot's rate. */
export function sessionSoFar(session: ClockSession, rows: PayrollRows, now: number, timeZone: string): PricedShift {
  const row = sessionShiftSoFar(session, now, timeZone);
  const { jobId, snapshot, computed } = price(row, rows);
  return {
    shift: row,
    jobId,
    computed,
    taxEnabled: snapshot?.tax_enabled ?? false,
    taxPercentage: snapshot?.tax_percentage ?? 0,
    calculationContext: null,
  };
}

/** A scheduled shift running now, cut off at `now`, keeping its own tax. */
export function shiftSoFar(shift: PricedShift, rows: PayrollRows, now: number, timeZone: string): PricedShift {
  const row = {
    ...shift.shift,
    job_id: shift.shift.job_id ?? null,
    start_time: shift.shift.start_time.slice(0, 5),
    end_time: timeString(minuteAligned(now), timeZone),
  };
  return { ...shift, shift: row, computed: price(row, rows).computed };
}
