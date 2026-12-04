import { describe, expect, mock, test } from "bun:test";
import type { WageSnapshotRow } from "@/data/reads";
import type { WageDraft } from "./draft";
import type { WageEdit } from "./editorSettings";
import { applyWrites, planWrites, type WageChangeTarget } from "./planner";
import { settingsFromRow, snapshotColumns, snapshotOn } from "./settings";
import { SNAPSHOT_SECTIONS, type SnapshotSection, type SnapshotSettings } from "./types";

// The i18n runtime loads its catalogs with a Vite-only import.
mock.module("@/i18n", () => ({ currentLanguage: () => "en", currentLocale: () => "en-GB", t: (key: string) => key }));
const { createDraft } = await import("./draft");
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
