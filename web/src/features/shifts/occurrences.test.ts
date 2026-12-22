import { describe, expect, test } from "bun:test";
import { copyRows, planDeletion, planOccurrenceEdit, withNote } from "./occurrences";

const pattern = {
  id: "p1",
  job_id: "job",
  exclusions: ["2026-12-01"],
  date_specific_notes: { "2026-12-08": "Inventory", "2026-12-15": "Keep" },
};
const original = { date: "2026-12-08", start: "08:00", end: "16:00" };
const unchanged = { date: "2026-12-08", start: "08:00", end: "16:00", note: "Inventory", noteEdited: false };

const ownRules = ["custom_pause_windows", "custom_supplements"] as const;

describe("editing one recurring occurrence", () => {
  test("a note-only change stays on the pattern for that date", () => {
    const plan = planOccurrenceEdit(pattern, original, { ...unchanged, note: "Stocktake", noteEdited: true });
    expect(plan).toEqual({ kind: "note", note: "Stocktake" });
    expect(withNote(pattern, original.date, "Stocktake")).toEqual({ "2026-12-08": "Stocktake", "2026-12-15": "Keep" });
  });

  test("clearing the note removes only that date's note", () => {
    const plan = planOccurrenceEdit(pattern, original, { ...unchanged, note: "  ", noteEdited: true });
    expect(plan).toEqual({ kind: "note", note: null });
    expect(withNote(pattern, original.date, null)).toEqual({ "2026-12-15": "Keep" });
  });

  test("a note set on another device for another date survives a note edit", () => {
    const saved = { ...pattern, date_specific_notes: { ...pattern.date_specific_notes, "2026-12-22": "Delivery" } };
    expect(withNote(saved, original.date, "Stocktake")).toEqual({ "2026-12-08": "Stocktake", "2026-12-15": "Keep", "2026-12-22": "Delivery" });
  });

  test("a note edit on a legacy occurrence ending at 00:00 stays a note", () => {
    const night = { date: "2026-12-08", start: "22:00", end: "00:00" };
    // The editor stores a midnight end as 24:00.
    const plan = planOccurrenceEdit(pattern, night, { ...night, end: "24:00", note: "Close", noteEdited: true });
    expect(plan).toEqual({ kind: "note", note: "Close" });
  });

  test("a time change stores a shift with the pattern's job and the note the pattern has when it saves", () => {
    const plan = planOccurrenceEdit(pattern, original, { ...unchanged, start: "09:00", end: "00:00" });
    expect(plan).toEqual({
      kind: "convert",
      insert: { job_id: "job", shift_date: "2026-12-08", start_time: "09:00", end_time: "24:00" },
      noteFromPattern: true,
      fromPattern: ["job_id", ...ownRules],
    });
  });

  test("another job goes with the occurrence, and the pattern keeps its own", () => {
    expect(planOccurrenceEdit(pattern, original, { ...unchanged, jobId: "shop" })).toMatchObject({
      kind: "convert",
      insert: { job_id: "shop" },
      fromPattern: ["start_time", "end_time", "custom_pause_windows"],
    });
  });

  test("a time left alone is the one the pattern has when the shift saves", () => {
    // Only the start changed, so an end moved on another device meanwhile is kept.
    expect(planOccurrenceEdit(pattern, original, { ...unchanged, start: "10:00" })).toMatchObject({ fromPattern: ["job_id", "end_time", ...ownRules] });
    expect(planOccurrenceEdit(pattern, original, { ...unchanged, end: "17:00" })).toMatchObject({ fromPattern: ["job_id", "start_time", ...ownRules] });
    expect(planOccurrenceEdit(pattern, original, { ...unchanged, date: "2026-12-09" })).toMatchObject({ fromPattern: ["job_id", "start_time", "end_time", ...ownRules] });
    // A later start with the midnight end left as it was leaves the end to the pattern too.
    const evening = { date: "2026-12-08", start: "18:00", end: "24:00" };
    expect(planOccurrenceEdit(pattern, evening, { ...unchanged, start: "19:00", end: "00:00" })).toMatchObject({ fromPattern: ["job_id", "end_time", ...ownRules] });
  });

  test("a time change with an edited note stores that note", () => {
    const plan = planOccurrenceEdit(pattern, original, { ...unchanged, start: "09:00", note: " Stocktake ", noteEdited: true });
    expect(plan).toMatchObject({ insert: { note: "Stocktake" }, noteFromPattern: false });
  });

  test("a time change with the note cleared stores a shift without one", () => {
    const plan = planOccurrenceEdit(pattern, original, { ...unchanged, start: "09:00", note: null, noteEdited: true });
    expect(plan).toEqual({
      kind: "convert",
      insert: { job_id: "job", shift_date: "2026-12-08", start_time: "09:00", end_time: "16:00" },
      noteFromPattern: false,
      fromPattern: ["job_id", "end_time", ...ownRules],
    });
  });

  test("the date's own break and supplements go to the shift", () => {
    const plan = planOccurrenceEdit(pattern, original, { ...unchanged, end: "17:00" });
    expect(plan).toMatchObject({ fromPattern: ["job_id", "start_time", "custom_pause_windows", "custom_supplements"] });
  });

  test("changed or reset supplements replace the date's own, and the break still goes along", () => {
    const fromPattern = ["job_id", "start_time", "end_time", "custom_pause_windows"];
    expect(planOccurrenceEdit(pattern, original, { ...unchanged, supplements: { rules: [] } })).toMatchObject({ insert: { custom_supplements: { rules: [] } }, fromPattern });
    const reset = planOccurrenceEdit(pattern, original, { ...unchanged, supplements: null });
    expect(reset).toMatchObject({ kind: "convert", fromPattern });
    expect(reset).not.toHaveProperty("insert.custom_supplements");
  });

  test("another job doesn't take the date's own supplements", () => {
    const plan = planOccurrenceEdit(pattern, original, { ...unchanged, jobId: "shop" });
    expect(plan).toMatchObject({ fromPattern: ["start_time", "end_time", "custom_pause_windows"] });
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
