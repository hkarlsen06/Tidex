import { describe, expect, test } from "bun:test";
import { payChangeJobColumns } from "./jobColumns";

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
});
