import { describe, expect, test } from "bun:test";
import { copyRows, planDeletion, planOccurrenceEdit } from "./occurrences";

const pattern = {
  id: "p1",
  job_id: "job",
  exclusions: ["2026-12-01"],
  date_specific_notes: { "2026-12-08": "Inventory", "2026-12-15": "Keep" },
};
const original = { date: "2026-12-08", start: "08:00", end: "16:00" };
const unchanged = { date: "2026-12-08", start: "08:00", end: "16:00", note: "Inventory", noteEdited: false };

describe("editing one recurring occurrence", () => {
  test("a note-only change stays on the pattern for that date", () => {
    const plan = planOccurrenceEdit(pattern, original, { ...unchanged, note: "Stocktake", noteEdited: true });
    expect(plan).toEqual({
      kind: "note",
      recurring: { date_specific_notes: { "2026-12-08": "Stocktake", "2026-12-15": "Keep" } },
    });
  });

  test("clearing the note removes only that date's note", () => {
    const plan = planOccurrenceEdit(pattern, original, { ...unchanged, note: "  ", noteEdited: true });
    expect(plan).toEqual({ kind: "note", recurring: { date_specific_notes: { "2026-12-15": "Keep" } } });
  });

  test("a time change excludes the date and stores a shift with the pattern's job and note", () => {
    const plan = planOccurrenceEdit(pattern, original, { ...unchanged, start: "09:00", end: "00:00" });
    expect(plan).toEqual({
      kind: "convert",
      insert: { job_id: "job", shift_date: "2026-12-08", start_time: "09:00", end_time: "24:00", note: "Inventory" },
      recurring: { exclusions: ["2026-12-01", "2026-12-08"], date_specific_notes: { "2026-12-15": "Keep" } },
    });
  });

  test("a moved occurrence keeps the pattern's other notes untouched when it had none", () => {
    const plan = planOccurrenceEdit(
      pattern,
      { date: "2026-12-22", start: "08:00", end: "16:00" },
      { date: "2026-12-23", start: "08:00", end: "16:00", note: null, noteEdited: false },
    );
    expect(plan).toEqual({
      kind: "convert",
      insert: { job_id: "job", shift_date: "2026-12-23", start_time: "08:00", end_time: "16:00" },
      recurring: { exclusions: ["2026-12-01", "2026-12-22"] },
    });
  });

  test("changed supplements convert even when the times are the same", () => {
    const supplements = { rules: [] };
    const plan = planOccurrenceEdit(pattern, original, { ...unchanged, supplements });
    expect(plan.kind).toBe("convert");
    if (plan.kind === "convert") expect(plan.insert.custom_supplements).toBe(supplements);
  });
});

describe("copy and delete", () => {
  test("a copy skips the source date and keeps job, times and supplements but not the note", () => {
    const source = {
      job_id: "job",
      shift_date: "2026-12-04",
      start_time: "22:00",
      end_time: "00:00",
      custom_supplements: { rules: [] },
      note: "Close",
    };
    expect(copyRows(source, ["2026-12-06", "2026-12-04", "2026-12-05", "2026-12-06"])).toEqual([
      { job_id: "job", shift_date: "2026-12-05", start_time: "22:00", end_time: "24:00", custom_supplements: { rules: [] } },
      { job_id: "job", shift_date: "2026-12-06", start_time: "22:00", end_time: "24:00", custom_supplements: { rules: [] } },
    ]);
  });

  test("deleting groups occurrences per pattern and removes stored shifts", () => {
    const plan = planDeletion([
      { id: "s1", shift_date: "2026-12-01" },
      { id: "virtual-p1-2026-12-08", recurring_id: "p1", shift_date: "2026-12-08" },
      { id: "virtual-p2-2026-12-09", recurring_id: "p2", shift_date: "2026-12-09" },
      { id: "virtual-p1-2026-12-15", recurring_id: "p1", shift_date: "2026-12-15" },
    ]);
    expect(plan.remove).toEqual(["s1"]);
    expect(Object.fromEntries(plan.exclude)).toEqual({ p1: ["2026-12-08", "2026-12-15"], p2: ["2026-12-09"] });
  });
});
