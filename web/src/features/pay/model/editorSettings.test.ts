import { describe, expect, mock, test } from "bun:test";
import type { SupplementRule } from "@payroll";
import type { WageSnapshotRow } from "@/data/reads";
import type { WageDraft } from "./draft";
import type { WageEdit } from "./editorSettings";
import { applyWrites, planWrites, type WageChangeTarget } from "./planner";
import { settingsFromRow, snapshotColumns, snapshotOn, snapshotUpdate } from "./settings";
import { SNAPSHOT_SECTIONS, type SnapshotSection, type SnapshotSettings } from "./types";

// The i18n runtime loads its catalogs with a Vite-only import.
mock.module("@/i18n", () => ({ currentLanguage: () => "en", currentLocale: () => "en-GB", t: (key: string) => key }));
const { applyBreakPatch, createDraft, draftSettings } = await import("./draft");
const { savedSettings } = await import("./editorSettings");

// Another device saves while the wage editor is open. Saving writes what the person changed and
// keeps the rest as the other device left it.

const row = (id: string, o: Partial<WageSnapshotRow> = {}) =>
  ({ id, job_id: "job", revision: 1, hourly_wage: 200, supplements: { rules: [] }, overtime: {}, tax_enabled: true, tax_percentage: 20, ...o }) as WageSnapshotRow;
const toRow = (id: string, s: SnapshotSettings) => ({ ...row(id), ...snapshotColumns(s) }) as WageSnapshotRow;

const baseline = row("baseline");
const raise = row("raise", { from_date: "2027-01-01", hourly_wage: 250 });

function save(edit: WageEdit, rows: WageSnapshotRow[]) {
  const target: WageChangeTarget = edit.entry ? { kind: "correcting", snapshotId: edit.entry.id } : { kind: "startingOn", date: edit.date };
  const saved = applyWrites(planWrites(target, savedSettings(edit, rows), rows), rows, toRow);
  return (date: string) => settingsFromRow(snapshotOn(date, saved)!);
}

const correcting = (entry: WageSnapshotRow, change: (d: WageDraft) => WageDraft): WageEdit => ({
  draft: change(createDraft(entry, false)),
  date: entry.from_date ?? "2026-12-04",
  openingDate: entry.from_date ?? "2026-12-04",
  entry,
  sections: new Set(SNAPSHOT_SECTIONS),
});

describe("savedSettings", () => {
  test("a wage correction keeps the tax another device gave the entry after the editor opened", () => {
    const edit = correcting(raise, (d) => ({ ...d, customWage: 260 }));
    const later = { ...raise, revision: 2, tax_percentage: 30 };
    const january = save(edit, [baseline, later])("2027-01-15");
    expect(january.hourlyWage).toBe(260);
    expect(january.taxPercentage).toBe(30);
  });

  test("a correction keeps the start another device moved the entry to, unless the person moved it", () => {
    const edit = correcting(raise, (d) => ({ ...d, customWage: 260 }));
    const moved = { ...raise, revision: 2, from_date: "2027-02-01" };
    const result = save(edit, [baseline, moved]);
    expect(result("2027-01-15").hourlyWage).toBe(200);
    expect(result("2027-02-15").hourlyWage).toBe(260);

    const movedHere = save({ ...edit, date: "2027-03-01" }, [baseline, moved]);
    expect(movedHere("2027-02-15").hourlyWage).toBe(200);
    expect(movedHere("2027-03-15").hourlyWage).toBe(260);
  });

  test("a new wage and tax change keeps the tax another device set when the person changed only the wage", () => {
    const sections = new Set<SnapshotSection>(["wage", "tax"]);
    const edit: WageEdit = {
      draft: { ...createDraft(baseline, false), customWage: 250 },
      date: "2027-01-01",
      openingDate: "2027-01-01",
      entry: null,
      sections,
    };
    const result = save(edit, [{ ...baseline, revision: 2, tax_percentage: 25 }]);
    expect(result("2027-01-15").hourlyWage).toBe(250);
    expect(result("2027-01-15").taxPercentage).toBe(25);
    expect(result("2026-12-15").taxPercentage).toBe(25);
  });

  test("with nothing saved in between, a correction writes what the person changed", () => {
    const edit = correcting(raise, (d) => ({ ...d, customWage: 260, taxPercentage: 35 }));
    const january = save(edit, [baseline, raise])("2027-01-15");
    expect([january.hourlyWage, january.taxPercentage]).toEqual([260, 35]);
  });
});

describe("supplements on top of an agreement", () => {
  const rule = (rate: number, extra: Partial<SupplementRule> = {}) => ({ days: [6], from: "00:00", to: "24:00", rate, ...extra }) as SupplementRule;
  const agreement = rule(40);
  const newerAgreement = rule(45);
  const local = rule(12, { origin: "local" });
  const version = (rules: SupplementRule[]) => ({ rates: { "3": 220, "4": 240 }, supplements: { rules } }) as never;

  test("a new pay grade and agreement version replace the agreement's rules and keep the local ones", () => {
    const entry = row("tariff", { wage_level: 3, tariff_type_id: "hotel", supplements: { rules: [agreement, local] } });
    const draft = { ...createDraft(entry, true), usesSavedTariffRates: false, wageLevel: 4, tariffVersion: version([newerAgreement]) };
    expect(draftSettings(draft, null).supplements.rules).toEqual([newerAgreement, local]);
  });

  test("a local rule added on an agreement saves after the agreement's rules with its tag", () => {
    const entry = row("tariff", { wage_level: 3, tariff_type_id: "hotel", supplements: { rules: [agreement] } });
    const added = { id: "new", days: [1], fromTime: "18:00", toTime: "21:00", type: "fixed" as const, value: 22, sourceRule: { ...rule(22), origin: "local" as const } };
    const draft = { ...createDraft(entry, true), supplements: [...createDraft(entry, true).supplements, added] };
    const saved = draftSettings(draft, null).supplements.rules;
    expect(saved[0]).toEqual(agreement);
    expect(saved[1]).toMatchObject({ days: [1], rate: 22, origin: "local" });
  });

  test("custom pay switched to an agreement carries only the rules tagged local", () => {
    const custom = rule(30);
    const entry = row("custom", { supplements: { rules: [custom, local] } });
    const draft = { ...createDraft(entry, true), usePreset: true, usesSavedTariffRates: false, wageLevel: 3, tariffVersion: version([agreement]) };
    expect(draftSettings(draft, null).supplements.rules).toEqual([agreement, local]);
  });

  test("an agreement switched to custom pay keeps every rule, local ones still tagged", () => {
    const entry = row("tariff", { wage_level: 3, tariff_type_id: "hotel", supplements: { rules: [agreement, local] } });
    const draft = { ...createDraft(entry, true), usePreset: false };
    const saved = draftSettings(draft, null).supplements.rules;
    expect(saved).toHaveLength(2);
    expect(saved[1]).toMatchObject({ rate: 12, origin: "local" });
  });
});

describe("break at a set time", () => {
  const fixed = row("fixed", { from_date: "2027-02-01", break_method: "fixed_offset", break_offset_minutes: 90 });

  test("picking the method with no saved offset starts at two hours", () => {
    const draft = applyBreakPatch(createDraft(baseline, false), { method: "fixed_offset" });
    expect(draftSettings(draft, null).breakOffsetMinutes).toBe(120);
  });

  test("the saved offset is sent only with the fixed_offset method and cleared otherwise", () => {
    const withOffset = draftSettings(createDraft(fixed, false), null);
    expect(snapshotColumns(withOffset)).toMatchObject({ break_method: "fixed_offset", break_offset_minutes: 90 });
    expect(snapshotUpdate(withOffset).clear).not.toContain("break_offset_minutes");

    const other = draftSettings(applyBreakPatch(createDraft(fixed, false), { method: "end_of_shift" }), null);
    expect(snapshotColumns(other).break_offset_minutes).toBeUndefined();
    expect(snapshotUpdate(other).clear).toContain("break_offset_minutes");
  });

  test("the offset is compared and copied with the other break settings", () => {
    const edit = correcting(fixed, (d) => applyBreakPatch(d, { offsetMinutes: 150 }));
    const saved = save(edit, [baseline, fixed])("2027-02-15");
    expect(saved.breakOffsetMinutes).toBe(150);
  });
});
