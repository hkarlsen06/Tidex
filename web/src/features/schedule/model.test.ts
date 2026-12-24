import { describe, expect, test } from "bun:test";
import type { EventRow } from "@/data/reads";
import type { PricedShift } from "@/features/shifts/pricing";
import { canMove, deletionSummary, moveTarget, toggled, toggledTarget, withDragged } from "./interaction";
import { buildDayItems, groupWeeks, isoWeekKey, listItemsForMonth, summarizeDay } from "./model";

function priced(id: string, date: string, start: string, end: string, gross: number, extra: Partial<PricedShift["shift"]> = {}): PricedShift {
  return {
    shift: { id, shift_date: date, start_time: start, end_time: end, job_id: "job", ...extra },
    jobId: "job",
    computed: { gross, paidHours: 8 },
    taxEnabled: false,
    taxPercentage: 0,
    calculationContext: null,
  } as unknown as PricedShift;
}

const event = (id: string, start: string, end: string, allDay: boolean): EventRow =>
  ({ id, start_date: start, end_date: end, is_all_day: allDay, start_time: allDay ? undefined : "10:00", end_time: allDay ? undefined : "11:00", note: id }) as EventRow;

const rules = { excluded: new Set<string>(), conflicting: new Set<string>(), currencyOf: () => "NOK" };
const range = { start: "2026-11-30", end: "2027-01-03" };

describe("week groups", () => {
  test("ISO week keys use the week-year, so a late-December week stays with its Thursday", () => {
    expect(isoWeekKey("2026-12-31")).toEqual({ key: "2026-W53", weekNumber: 53 });
    expect(isoWeekKey("2027-01-01")).toEqual({ key: "2026-W53", weekNumber: 53 });
    expect(isoWeekKey("2027-01-04")).toEqual({ key: "2027-W01", weekNumber: 1 });
  });

  test("weekly totals are after tax where the job has tax on, and leave excluded shifts out", () => {
    const taxed = { ...priced("a", "2026-12-07", "08:00", "16:00", 1600), taxEnabled: true, taxPercentage: 25 };
    const shifts = [taxed, priced("b", "2026-12-08", "08:00", "16:00", 1200), priced("c", "2026-12-09", "08:00", "16:00", 500), priced("d", "2026-12-14", "08:00", "16:00", 900)];
    const byDate = buildDayItems(shifts, [], range);
    const items = listItemsForMonth(byDate, { start: "2026-12-01", end: "2026-12-31" }, { jobId: null, today: null });
    const groups = groupWeeks(items, { ...rules, excluded: new Set(["b"]) });
    expect(groups.map((g) => [g.key, g.total])).toEqual([
      ["2026-W50", [{ currency: "NOK", amount: 1200 + 500 }]],
      ["2026-W51", [{ currency: "NOK", amount: 900 }]],
    ]);
  });
});

describe("list items", () => {
  const month = { start: "2026-12-01", end: "2026-12-31" };

  test("a multi-day event appears once, on its first date in the month", () => {
    const byDate = buildDayItems([], [event("trip", "2026-11-28", "2026-12-03", true)], range);
    const items = listItemsForMonth(byDate, month, { jobId: null, today: null });
    expect(items.map((i) => [i.id, i.date])).toEqual([["trip", "2026-12-01"]]);
  });

  test("the job filter drops other jobs' shifts but keeps events", () => {
    const other = { ...priced("x", "2026-12-02", "08:00", "12:00", 100), jobId: "other" } as PricedShift;
    const byDate = buildDayItems([priced("a", "2026-12-02", "13:00", "16:00", 100), other], [event("e", "2026-12-02", "2026-12-02", false)], range);
    const items = listItemsForMonth(byDate, month, { jobId: "job", today: null });
    expect(items.map((i) => i.id)).toEqual(["e", "a"]);
  });

  test("today gets a placeholder only when no shift or event covers it", () => {
    const empty = listItemsForMonth(buildDayItems([], [], range), month, { jobId: null, today: "2026-12-04" });
    expect(empty.map((i) => i.kind)).toEqual(["today"]);
    const covered = buildDayItems([], [event("trip", "2026-12-03", "2026-12-05", true)], range);
    expect(listItemsForMonth(covered, month, { jobId: null, today: "2026-12-04" }).map((i) => i.kind)).toEqual(["event"]);
  });
});

describe("day summary", () => {
  test("spans the earliest start to the latest end, past midnight when a shift crosses it", () => {
    const items = buildDayItems([priced("a", "2026-12-04", "09:00", "12:00", 300), priced("b", "2026-12-04", "22:00", "06:00", 900)], [], range).get("2026-12-04")!;
    const summary = summarizeDay(items, rules);
    expect([summary.opens, summary.closes, summary.closesNextDay]).toEqual(["09:00", "06:00", true]);
    expect(summary.net).toEqual([{ currency: "NOK", amount: 1200 }]);
  });

  test("a day that ends exactly at midnight closes at 24:00 and excluded shifts add no pay", () => {
    const items = buildDayItems([priced("a", "2026-12-04", "16:00", "00:00", 800), priced("b", "2026-12-04", "17:00", "21:00", 400)], [], range).get("2026-12-04")!;
    const summary = summarizeDay(items, { ...rules, excluded: new Set(["b"]), conflicting: new Set(["a", "b"]) });
    expect([summary.closes, summary.closesNextDay, summary.hasConflict, summary.net[0]?.amount]).toEqual(["24:00", false, true, 800]);
  });
});

describe("day summary for a screen reader", () => {
  test("lists each shift in start order, the workplaces once, and what is left out of the total", () => {
    const night = priced("n", "2026-12-04", "22:00", "06:00", 900, { job_id: "bar" });
    const day = { ...priced("d", "2026-12-04", "09:00", "12:00", 300), jobId: "cafe" } as PricedShift;
    const more = { ...priced("m", "2026-12-04", "13:00", "14:00", 100), jobId: "cafe" } as PricedShift;
    const items = buildDayItems([night, day, more], [], range).get("2026-12-04")!;
    const names: Record<string, string> = { cafe: "Cafe", job: "Bar" };
    const summary = summarizeDay(items, { ...rules, excluded: new Set(["m"]), workplaceOf: (id) => (id ? names[id] ?? null : null) });
    expect(summary.times).toEqual([
      { start: "09:00", end: "12:00", nextDay: false },
      { start: "13:00", end: "14:00", nextDay: false },
      { start: "22:00", end: "06:00", nextDay: true },
    ]);
    expect(summary.workplaces).toEqual(["Cafe", "Bar"]);
    expect(summary.hasExcluded).toBe(true);
    expect(summarizeDay(items, rules).workplaces).toEqual([]);
  });
});

describe("selection and copy rules", () => {
  const source = priced("s", "2026-12-04", "08:00", "16:00", 1);

  test("toggling and dragging keep dates sorted and unique", () => {
    expect(toggled(["2026-12-05"], "2026-12-03")).toEqual(["2026-12-03", "2026-12-05"]);
    expect(toggled(["2026-12-03"], "2026-12-03")).toEqual([]);
    expect(withDragged(["2026-12-05"], ["2026-12-03", "2026-12-04", "2026-12-05"], (d) => d !== "2026-12-04")).toEqual(["2026-12-03", "2026-12-05"]);
  });

  test("a copy's source date is never a target", () => {
    const state = { kind: "copying" as const, source, targets: [] };
    expect(toggledTarget(state, "2026-12-04")).toBe(state);
    expect(toggledTarget(state, "2026-12-09")).toEqual({ ...state, targets: ["2026-12-09"] });
  });

  test("only stored shifts move, and tapping the source date cancels", () => {
    expect(canMove(source)).toBe(true);
    expect(canMove(priced("r", "2026-12-04", "08:00", "16:00", 1, { recurring_id: "p" }))).toBe(false);
    expect(moveTarget(source, "2026-12-04")).toBeNull();
    expect(moveTarget(source, "2026-12-05")).toBe("2026-12-05");
  });

  test("a delete counts stored shifts and occurrences apart", () => {
    const summary = deletionSummary([source, priced("o", "2026-12-11", "08:00", "16:00", 1, { recurring_id: "p" })]);
    expect(summary).toEqual({ count: 2, stored: 1, occurrences: 1, recurring: true });
  });
});
