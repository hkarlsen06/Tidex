import { describe, expect, mock, test } from "bun:test";
import type { WageSnapshotRow } from "@/data/reads";
import { snapshotUpdate } from "./settings";

// The i18n runtime loads its catalogs with a Vite-only import.
mock.module("@/i18n", () => ({ currentLanguage: () => "en", currentLocale: () => "en-GB", t: (key: string) => key }));
const { createDraft, draftSettings, resetWageAddition, selectAgreement, selectWageLevel, setAgreementWage } = await import("./draft");

// An own hourly wage on agreement pay (docs/agreement-wage-addition.md): the table rate plus the
// user's addition, which a level change keeps and another agreement resets.

const retail = { rates: { "5": 221.31, "6": 271.64 }, supplements: { rules: [] }, overtime: undefined } as never;
const row = (o: Partial<WageSnapshotRow> = {}) =>
  ({ id: "entry", job_id: "job", revision: 1, hourly_wage: 271.64, wage_level: 6, tariff_type_id: "hk_retail", supplements: { rules: [] }, overtime: {}, ...o }) as WageSnapshotRow;
/** A new agreement draft at level 6, with the rates loaded. */
const fresh = () => ({ ...createDraft(null, true), tariffTypeId: "hk_retail", wageLevel: 6, tariffVersion: retail });
const wage = (draft: Parameters<typeof draftSettings>[0]) => {
  const { hourlyWage, wageAddition } = draftSettings(draft, null);
  return { hourlyWage, wageAddition };
};

describe("agreement wage", () => {
  test("starts at the table rate and saves the typed wage as table rate plus addition", () => {
    expect(wage(fresh())).toEqual({ hourlyWage: 271.64, wageAddition: null });
    expect(wage(setAgreementWage(fresh(), 290.14))).toEqual({ hourlyWage: 290.14, wageAddition: 18.5 });
    expect(wage(setAgreementWage(fresh(), 260))).toEqual({ hourlyWage: 260, wageAddition: -11.64 });
  });

  test("another level keeps the addition, and Use agreement rate drops it", () => {
    const raised = setAgreementWage(fresh(), 290.14);
    expect(wage(selectWageLevel(raised, 5))).toEqual({ hourlyWage: 239.81, wageAddition: 18.5 });
    expect(wage(resetWageAddition(raised))).toEqual({ hourlyWage: 271.64, wageAddition: null });
  });

  test("another agreement starts at its table rate, and the same one keeps the addition", () => {
    const raised = setAgreementWage(fresh(), 290.14);
    expect(selectAgreement(raised, "hk_wholesale", "hk_retail", true).wageAddition).toBe(0);
    // The picker passes null while its questions are open, then lands on the same agreement.
    const reopened = selectAgreement(selectAgreement(raised, null, "hk_retail", true), "hk_retail", "hk_retail", true);
    expect(wage({ ...reopened, tariffVersion: retail })).toEqual({ hourlyWage: 290.14, wageAddition: 18.5 });
  });

  test("a saved entry keeps its wage and addition until a level is picked", () => {
    const saved = createDraft(row({ hourly_wage: 290.14, wage_addition: 18.5 }), true);
    expect(wage(saved)).toEqual({ hourlyWage: 290.14, wageAddition: 18.5 });
    expect(wage({ ...selectWageLevel(saved, 5), tariffVersion: retail })).toEqual({ hourlyWage: 239.81, wageAddition: 18.5 });
    // Editing the wage before picking a level measures it against the saved table rate.
    expect(wage(setAgreementWage(saved, 300))).toEqual({ hourlyWage: 300, wageAddition: 28.36 });
  });

  test("an entry saved before additions shows its saved wage until a level is picked", () => {
    const old = createDraft(row({ hourly_wage: 250 }), true);
    expect(wage(old)).toEqual({ hourlyWage: 250, wageAddition: null });
    expect(wage({ ...selectWageLevel(old, 5), tariffVersion: retail })).toEqual({ hourlyWage: 221.31, wageAddition: null });
  });

  test("custom pay saves no addition, and every save sends or clears it", () => {
    const custom = { ...setAgreementWage(fresh(), 290.14), usePreset: false, customWage: 300 };
    expect(wage(custom)).toEqual({ hourlyWage: 300, wageAddition: null });
    expect(snapshotUpdate(draftSettings(custom, null)).clear).toContain("wage_addition");
    expect(snapshotUpdate(draftSettings(setAgreementWage(fresh(), 290.14), null)).set.wage_addition).toBe(18.5);
  });
});
