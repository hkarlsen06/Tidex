import { describe, expect, test } from "bun:test";
import { halfTaxMonthEdit, payChangeJobColumns } from "./jobColumns";

describe("payChangeJobColumns", () => {
  // Saved as two writes from one render, the second sent the revision the first had replaced.
  test("a new payday and half-tax month go in one job update", () => {
    const columns = payChangeJobColumns({ payday: { payrollDay: 20, paydayHistory: [] }, periods: null, halfTaxMonth: 11 });
    expect(columns?.set).toMatchObject({ payroll_day: 20, half_tax_month: 11 });
  });

  test("turning the half-tax month off writes the job even when nothing else changes", () => {
    expect(payChangeJobColumns({ payday: null, periods: null, halfTaxMonth: null })).toEqual({ set: {}, clear: ["half_tax_month"] });
    expect(payChangeJobColumns({ payday: null, periods: null })).toBeNull();
  });

  test("a wage-only save leaves the half-tax month another device moved while the editor was open", () => {
    // The editor opened with December; another device has since chosen November.
    const opening = 12;
    expect(payChangeJobColumns({ payday: null, periods: null, ...halfTaxMonthEdit(opening, 12) })).toBeNull();
    expect(payChangeJobColumns({ payday: null, periods: null, ...halfTaxMonthEdit(opening, 6) })?.set).toEqual({ half_tax_month: 6 });
    expect(payChangeJobColumns({ payday: null, periods: null, ...halfTaxMonthEdit(opening, null) })?.clear).toEqual(["half_tax_month"]);
  });
});
