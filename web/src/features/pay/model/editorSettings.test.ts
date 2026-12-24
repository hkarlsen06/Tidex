import { describe, expect, mock, test } from "bun:test";
import type { SupplementRule } from "@payroll";
import type { WageSnapshotRow } from "@/data/reads";
import type { WageDraft } from "./draft";
import type { WageEdit } from "./editorSettings";
import { applyWrites, planWrites, type WageChangeTarget } from "./planner";
import { isOvertimeValidForEditing, ONE_RATE_RULES, withDailyThreshold } from "./overtime";
import { settingsFromRow, snapshotColumns, snapshotOn, snapshotUpdate } from "./settings";
import { SNAPSHOT_SECTIONS, type SnapshotSection, type SnapshotSettings } from "./types";

// The i18n runtime loads its catalogs with a Vite-only import.
mock.module("@/i18n", () => ({ currentLanguage: () => "en", currentLocale: () => "en-GB", t: (key: string) => key }));
const { applyBreakPatch, applyTariffOvertimeDefault, canSaveDraft, createDraft, draftSettings, draftTableRate, rebaseDraft, setOvertimeEnabled } =
  await import("./draft");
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

describe("a new change moved to another entry's dates", () => {
  // The date field commits every finished segment, so typing a date passes through other entries.
  test("keeps what the person changed, also where it matched an entry passed on the way", () => {
    const later = row("later", { from_date: "2027-06-01", hourly_wage: 270 });
    const typed = { ...createDraft(baseline, false), customWage: 250 };
    const moved = rebaseDraft(rebaseDraft(typed, raise), later);
    expect(draftSettings(moved, null).hourlyWage).toBe(250);

    const edit: WageEdit = { draft: rebaseDraft(typed, raise), date: "2027-01-01", openingDate: "2026-12-04", entry: null, sections: new Set(["wage"]) };
    expect(save(edit, [baseline, { ...raise, revision: 2, hourly_wage: 255 }])("2027-01-15").hourlyWage).toBe(250);
  });

  test("a section the person left alone follows each entry", () => {
    const later = row("later", { from_date: "2027-06-01", hourly_wage: 270 });
    const moved = rebaseDraft(rebaseDraft({ ...createDraft(baseline, false), taxPercentage: 35 }, raise), later);
    expect([draftSettings(moved, null).hourlyWage, draftSettings(moved, null).taxPercentage]).toEqual([270, 35]);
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

describe("overtime marker on an agreement entry", () => {
  const rules = [{ days: [1, 2, 3, 4, 5, 6, 7], appliesOnHolidays: true, from: "00:00", to: "24:00", percent: 50 }] as never;
  const agreementOvertime = { enabled: true, weeklyThresholdHours: 40, dailyThresholdHours: 9, retainSupplements: false, rules };
  const version = { id: "v", tariff_type_id: "t", effective_date: "2026-01-01", rates: { "1": 200 }, supplements: { rules: [] }, overtime: agreementOvertime } as never;
  const agreementRow = (overtime: object) => row("agreement", { wage_level: 1, tariff_type_id: "t", overtime } as never);
  const open = (overtime: object) => ({ ...createDraft(agreementRow(overtime), true), tariffVersion: version });

  test("untouched overtime saves as stored, with or without a marker", () => {
    expect(draftSettings(open(agreementOvertime), null).overtime).toEqual(agreementOvertime);
    const marked = { ...agreementOvertime, followsAgreement: false };
    expect(draftSettings(open(marked), null).overtime).toEqual(marked);
  });

  test("edited overtime that differs from the agreement is marked false", () => {
    const stored = { ...agreementOvertime, dailyThresholdHours: undefined, followsAgreement: true };
    const draft = open(stored);
    const edited = { ...draft, overtime: { ...draft.overtime, dailyThresholdHours: 8 } };
    expect(draftSettings(edited, null).overtime.followsAgreement).toBe(false);
  });

  test("turning the daily limit off is marked false", () => {
    const draft = open({ ...agreementOvertime, followsAgreement: true });
    const edited = { ...draft, overtime: { ...draft.overtime, dailyThresholdHours: undefined } };
    expect(draftSettings(edited, null).overtime.followsAgreement).toBe(false);
  });

  test("updating from the agreement after an edit is marked true", () => {
    const draft = open({ ...agreementOvertime, dailyThresholdHours: 7, followsAgreement: false });
    const edited = { ...draft, overtime: { ...draft.overtime, thresholdHours: 35 } };
    const updated = applyTariffOvertimeDefault(edited, true);
    expect(draftSettings(updated, null).overtime).toEqual({ ...agreementOvertime, followsAgreement: true });
  });

  test("updating from the agreement marks a saved copy that already matched it", () => {
    const draft = open({ ...agreementOvertime, followsAgreement: false });
    expect(draftSettings(applyTariffOvertimeDefault(draft, true), null).overtime).toEqual({ ...agreementOvertime, followsAgreement: true });
  });

  test("turning overtime on for an agreement entry saved without it starts from the agreement", () => {
    const draft = setOvertimeEnabled(open({ enabled: false, weeklyThresholdHours: 40, rules: [], retainSupplements: false }), true);
    expect(draftSettings(draft, null).overtime).toEqual({ ...agreementOvertime, followsAgreement: true });
  });

  test("an edit with no agreement version loaded is marked false", () => {
    const draft = { ...open(agreementOvertime), tariffVersion: null };
    const edited = { ...draft, overtime: { ...draft.overtime, thresholdHours: 35 } };
    expect(draftSettings(edited, null).overtime.followsAgreement).toBe(false);
  });

  test("custom pay carries no marker, also when switched from an agreement", () => {
    const custom = draftSettings(createDraft(row("custom", { overtime: agreementOvertime }), true), null);
    expect(custom.overtime).not.toHaveProperty("followsAgreement");
    const switched = { ...open({ ...agreementOvertime, followsAgreement: true }), usePreset: false };
    expect(draftSettings(switched, null).overtime).not.toHaveProperty("followsAgreement");
  });
});

describe("overtime ownership through the planner", () => {
  const rules = [{ days: [1, 2, 3, 4, 5, 6, 7], appliesOnHolidays: true, from: "00:00", to: "24:00", percent: 50 }] as never;
  const agreementOvertime = { enabled: true, weeklyThresholdHours: 40, dailyThresholdHours: 9, retainSupplements: false, rules };
  const version = { id: "v", tariff_type_id: "t", effective_date: "2026-01-01", rates: { "1": 200 }, supplements: { rules: [] }, overtime: agreementOvertime } as never;
  const entry = (id: string, follows: boolean | undefined, from?: string) =>
    row(id, { wage_level: 1, tariff_type_id: "t", ...(from ? { from_date: from } : {}), overtime: { ...agreementOvertime, ...(follows === undefined ? {} : { followsAgreement: follows }) } } as never);
  const edit = (target: WageSnapshotRow, change: (d: WageDraft) => WageDraft = (d) => d): WageEdit => ({
    draft: change({ ...createDraft(target, true), tariffVersion: version }),
    date: target.from_date ?? "2026-12-04",
    openingDate: target.from_date ?? "2026-12-04",
    entry: target,
    sections: new Set(SNAPSHOT_SECTIONS),
  });
  const followsOn = (result: ReturnType<typeof save>, date: string) => result(date).overtime.followsAgreement;

  test("an explicit update from the agreement writes the marker when the values already match", () => {
    for (const stored of [false, undefined]) {
      const first = entry("first", stored);
      const result = save(edit(first, (d) => applyTariffOvertimeDefault(d, true)), [first]);
      expect(followsOn(result, "2026-12-15")).toBe(true);
    }
  });

  test("switching an agreement to custom pay drops the marker and keeps the daily limit", () => {
    const first = entry("first", true);
    const saved = save(edit(first, (d) => ({ ...d, usePreset: false })), [first])("2026-12-15");
    expect(saved.tariffTypeId).toBeNull();
    expect(saved.overtime).not.toHaveProperty("followsAgreement");
    expect(saved.overtime.dailyThresholdHours).toBe(9);
  });

  test("untouched overtime is neither written nor carried forward", () => {
    for (const stored of [true, false, undefined]) {
      const first = entry("first", stored);
      const later = entry("later", stored, "2027-01-01");
      const result = save(edit(first, (d) => ({ ...d, taxPercentage: 30 })), [first, later]);
      expect(followsOn(result, "2026-12-15")).toBe(stored);
      expect(followsOn(result, "2027-01-15")).toBe(stored);
      expect(result("2027-01-15").taxPercentage).toBe(30);
    }
  });

  test("a change of owner reaches later entries with the old owner or none, and stops at another owner", () => {
    const first = entry("first", false);
    const same = entry("same", false, "2027-01-01");
    // An older build saved this one without its owner.
    const unmarked = entry("unmarked", undefined, "2027-02-01");
    const other = entry("other", true, "2027-03-01");
    const after = entry("after", false, "2027-04-01");
    const result = save(edit(first, (d) => applyTariffOvertimeDefault(d, true)), [first, same, unmarked, other, after]);
    expect(["2026-12-15", "2027-01-15", "2027-02-15", "2027-03-15", "2027-04-15"].map((date) => followsOn(result, date))).toEqual([true, true, true, true, false]);
  });

  test("an overtime edit reaches a later entry an older build saved without its owner", () => {
    const first = entry("first", true);
    const unmarked = entry("unmarked", undefined, "2027-01-01");
    const result = save(edit(first, (d) => ({ ...d, overtime: { ...d.overtime, thresholdHours: 45 } })), [first, unmarked]);
    expect(result("2027-01-15").overtime).toMatchObject({ weeklyThresholdHours: 45, followsAgreement: false });
  });

  test("overtime carried to a later custom pay entry keeps its daily limit without an owner", () => {
    const first = entry("first", false);
    const custom = row("custom", { from_date: "2027-01-01", overtime: agreementOvertime } as never);
    const result = save(edit(first, (d) => applyTariffOvertimeDefault(d, true)), [first, custom]);
    // The server would drop the daily limit from custom pay marked as the agreement's.
    expect(result("2027-01-15").overtime).not.toHaveProperty("followsAgreement");
    expect(result("2027-01-15").overtime.dailyThresholdHours).toBe(9);
  });
});

describe("the day the daily limit starts", () => {
  const rules = ONE_RATE_RULES as never;
  const stored = { enabled: true, weeklyThresholdHours: 40, dailyThresholdHours: 9, dailyThresholdFrom: "2027-01-01", retainSupplements: false, rules };
  const open = () => createDraft(row("entry", { overtime: stored } as never), false);

  test("untouched overtime saves as stored", () => {
    expect(draftSettings(open(), null).overtime).toEqual(stored);
  });

  test("it survives an edit of another overtime field", () => {
    const draft = open();
    const edited = { ...draft, overtime: { ...draft.overtime, thresholdHours: 37.5 } };
    expect(draftSettings(edited, null).overtime).toMatchObject({ weeklyThresholdHours: 37.5, dailyThresholdFrom: "2027-01-01" });
  });

  test("it is dropped with the daily limit and comes back with it", () => {
    const draft = open();
    const off = { ...draft, overtime: withDailyThreshold(draft.overtime, undefined) };
    expect(draftSettings(off, null).overtime).not.toHaveProperty("dailyThresholdFrom");
    const on = { ...off, overtime: withDailyThreshold(off.overtime, 9) };
    expect(draftSettings(on, null).overtime.dailyThresholdFrom).toBe("2027-01-01");
  });

  test("a limit of other hours is the user's own and counts on every day", () => {
    const draft = open();
    const eight = { ...draft, overtime: withDailyThreshold(draft.overtime, 8) };
    expect(draftSettings(eight, null).overtime).not.toHaveProperty("dailyThresholdFrom");
    const nine = { ...eight, overtime: withDailyThreshold(eight.overtime, 9) };
    expect(draftSettings(nine, null).overtime.dailyThresholdFrom).toBe("2027-01-01");
  });

  test("a start date that is not a real day makes the overtime invalid", () => {
    expect(isOvertimeValidForEditing({ ...stored, dailyThresholdFrom: "2027-02-30" })).toBe(false);
    expect(isOvertimeValidForEditing(stored)).toBe(true);
  });
});

// The catalogue's agriculture rates start on 22 December 2026, so an entry saved for a date before
// that opens with no version for its date.
describe("an agreement entry dated before the catalogue's first version", () => {
  const supplements = { rules: [{ days: [6, 7], from: "00:00", to: "24:00", percent: 25 }] as SupplementRule[] };
  const overtime = {
    enabled: true,
    weeklyThresholdHours: 40,
    retainSupplements: true,
    rules: [false, true].map((appliesOnHolidays) => ({ days: [1, 2, 3, 4, 5, 6, 7], from: "00:00", to: "24:00", percent: 40, appliesOnHolidays })),
  };
  const saved = row("farm", { from_date: "2026-11-20", hourly_wage: 182.8, wage_level: 1, tariff_type_id: "agriculture_relief_allmenngjort", supplements, overtime } as never);

  test("opens on its saved rate and saves an edit with the wage, grade and rules it had", () => {
    const draft = createDraft(saved, true);
    expect(draft.tariffVersion).toBeNull();
    expect(canSaveDraft(draft)).toBe(true);
    expect(draftTableRate(draft)).toBe(182.8);

    const edited = draftSettings({ ...draft, taxPercentage: 30 }, "2026-11-20");
    expect(edited).toMatchObject({ hourlyWage: 182.8, wageLevel: 1, wageAddition: null, tariffTypeId: "agriculture_relief_allmenngjort", supplements, taxPercentage: 30 });
    expect(edited.overtime).toMatchObject(overtime);
  });
});
