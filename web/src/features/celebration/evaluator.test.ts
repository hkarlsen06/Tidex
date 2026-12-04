import { describe, expect, test } from "bun:test";
import { computeShiftsForMonth, type PayrollInput, type PricedShift } from "@payroll";
import {
  celebrationStateKey,
  evaluateCelebration,
  initialCountUpValue,
  nextShiftEnd,
  parseCelebrationState,
  paydayCelebrationEligible,
  paydayStateKey,
  recheckDelayMs,
} from "./evaluator";
import { isFirstShiftSave } from "./highlight";

const ZONE = "Europe/Oslo";
const at = (iso: string) => new Date(iso);

/** Prices shifts in March 2026 at 200 an hour with no breaks, through the real engine. */
function priced(rows: { id: string; date: string; start: string; end: string; recurring?: boolean }[]): PricedShift[] {
  const input: PayrollInput = {
    settings: { payroll_day: 20 },
    jobs: [{ id: "job", name: "Cafe", currency: "kr", is_default: true, sort_order: 0 }],
    snapshots: [
      { id: "snap", job_id: "job", hourly_wage: 200, supplements: { rules: [] }, tax_enabled: false, break_enabled: false },
    ],
    shifts: rows
      .filter((r) => !r.recurring)
      .map((r) => ({ id: r.id, job_id: "job", shift_date: r.date, start_time: r.start, end_time: r.end })),
    recurring: rows
      .filter((r) => r.recurring)
      .map((r) => ({
        id: r.id,
        job_id: "job",
        start_time: `${r.start}:00+00`,
        end_time: `${r.end}:00+00`,
        repeat_interval_weeks: 0,
        selected_days: { [String(new Date(`${r.date}T12:00:00Z`).getUTCDay())]: r.date },
        end_condition: { type: "end_date", date: r.date },
        exclusions: [],
      })),
  };
  return computeShiftsForMonth(input, 2026, 3, ZONE);
}

const MONTH = priced([
  { id: "a", date: "2026-03-02", start: "08:00", end: "12:00" }, // 800
  { id: "b", date: "2026-03-03", start: "08:00", end: "13:00" }, // 1000
  { id: "c", date: "2026-03-04", start: "08:00", end: "16:00" }, // 1600
  { id: "d", date: "2026-03-05", start: "08:00", end: "16:00" }, // 1600
  { id: "night", date: "2026-03-10", start: "22:00", end: "06:00" },
]);
const pick = (...ids: string[]) => MONTH.filter((s) => ids.includes(s.shift.id));

function evaluate(shifts: PricedShift[], now: string, previous: Parameters<typeof evaluateCelebration>[0]["previous"], options: { tax?: boolean; value?: number } = {}) {
  return evaluateCelebration({
    shifts,
    previous,
    displayValue: options.value ?? 0,
    displayTaxEnabled: options.tax ?? false,
    currency: "kr",
    now: at(now),
    timeZone: ZONE,
  });
}

describe("celebration evaluator", () => {
  test("the first look at a month only stores a baseline", () => {
    const result = evaluate(pick("a", "b", "c"), "2026-03-20T12:00:00+01:00", null, { value: 3400 });
    expect(result).toEqual({ kind: "store", state: { lastDisplayValue: 3400, completedShiftIds: ["a", "b", "c"], displayTaxEnabled: false } });
  });

  test("nothing newly ended stores the fresh value", () => {
    const previous = { lastDisplayValue: 800, completedShiftIds: ["a"], displayTaxEnabled: false };
    const result = evaluate(pick("a", "b"), "2026-03-03T10:00:00+01:00", previous, { value: 900 });
    expect(result.kind).toBe("store");
    expect(result.state.lastDisplayValue).toBe(900);
  });

  test("a newly ended shift shows the sheet with the month's figures", () => {
    const previous = { lastDisplayValue: 800, completedShiftIds: ["a"], displayTaxEnabled: false };
    const result = evaluate(pick("a", "b"), "2026-03-03T13:00:00+01:00", previous, { value: 1800 });
    expect(result.kind).toBe("show");
    if (result.kind !== "show") return;
    expect(result.data.previousDisplayValue).toBe(800);
    expect(result.data.newDisplayValue).toBe(1800);
    expect(result.data.featuredShift?.shift.id).toBe("b");
    expect(result.data.completedShiftCount).toBe(1);
    expect(result.data.animateFrom).toBeNull();
    // One earlier and one new: rotation index 2.
    expect(result.data.message).toBe("wellEarned");
    expect(result.state.completedShiftIds).toEqual(["a", "b"]);
  });

  test("the highest-paid new shift is featured, the earliest on a tie", () => {
    const previous = { lastDisplayValue: 0, completedShiftIds: [], displayTaxEnabled: false };
    const result = evaluate(pick("a", "c", "d"), "2026-03-06T00:00:00+01:00", previous);
    expect(result.kind === "show" && result.data.featuredShift?.shift.id).toBe("c");
    expect(result.kind === "show" && result.data.message).toBe("firstShiftThisMonth");
  });

  test("beating two earlier shifts is the month's best; beating one is not", () => {
    const twoEarlier = { lastDisplayValue: 1800, completedShiftIds: ["a", "b"], displayTaxEnabled: false };
    const best = evaluate(pick("a", "b", "c"), "2026-03-04T16:00:00+01:00", twoEarlier);
    expect(best.kind === "show" && best.data.message).toBe("bestShiftThisMonth");

    const oneEarlier = { lastDisplayValue: 800, completedShiftIds: ["a"], displayTaxEnabled: false };
    const notBest = evaluate(pick("a", "c"), "2026-03-04T16:00:00+01:00", oneEarlier);
    expect(notBest.kind === "show" && notBest.data.message).toBe("wellEarned");

    // Equal to the best earlier shift rotates: earlier 3 + new 1.
    const tie = evaluate(pick("a", "b", "c", "d"), "2026-03-05T16:00:00+01:00", { lastDisplayValue: 0, completedShiftIds: ["a", "b", "c"], displayTaxEnabled: false });
    expect(tie.kind === "show" && tie.data.message).toBe("greatJob");
  });

  test("a changed tax basis starts the amount at the new value", () => {
    const previous = { lastDisplayValue: 800, completedShiftIds: ["a"], displayTaxEnabled: false };
    const result = evaluate(pick("a", "b"), "2026-03-03T13:00:00+01:00", previous, { value: 1260, tax: true });
    expect(result.kind === "show" && result.data.animateFrom).toBe(1260);
  });

  test("a night shift ends the next morning in the user's zone", () => {
    const previous = { lastDisplayValue: 0, completedShiftIds: [], displayTaxEnabled: false };
    expect(evaluate(pick("night"), "2026-03-10T23:30:00+01:00", previous).kind).toBe("store");
    expect(evaluate(pick("night"), "2026-03-11T06:00:00+01:00", previous).kind).toBe("show");
  });

  test("recurring occurrences count like stored shifts", () => {
    const recurring = priced([{ id: "r", date: "2026-03-12", start: "09:00", end: "11:00", recurring: true }]);
    expect(recurring).toHaveLength(1);
    const result = evaluate(recurring, "2026-03-12T11:00:00+01:00", { lastDisplayValue: 0, completedShiftIds: [], displayTaxEnabled: false });
    expect(result.kind).toBe("show");
  });

  test("the re-check wakes five seconds after the next end", () => {
    const now = at("2026-03-03T09:00:00+01:00");
    const end = nextShiftEnd(pick("a", "b", "c"), now, ZONE);
    expect(end?.toISOString()).toBe("2026-03-03T12:00:00.000Z");
    expect(recheckDelayMs(end!, now)).toBe(4 * 3600_000 + 5000);
    expect(nextShiftEnd(pick("a"), at("2026-03-20T00:00:00Z"), ZONE)).toBeNull();
  });

  test("the count-up starts at the last figure, or at zero when it is unchanged", () => {
    expect(initialCountUpValue({ previousDisplayValue: 800, newDisplayValue: 1800, animateFrom: null })).toBe(800);
    expect(initialCountUpValue({ previousDisplayValue: 1800, newDisplayValue: 1800.005, animateFrom: null })).toBe(0);
    expect(initialCountUpValue({ previousDisplayValue: 800, newDisplayValue: 1800, animateFrom: 1800 })).toBe(1800);
  });

  test("a stored state that does not parse counts as none", () => {
    expect(parseCelebrationState("{oops")).toBeNull();
    expect(parseCelebrationState(JSON.stringify({ lastDisplayValue: 1 }))).toBeNull();
    expect(celebrationStateKey("u1", 2026, 3)).toBe("celebration_state.u1.2026.3");
    expect(paydayStateKey("u1")).toBe("payday_celebrated.u1");
  });
});

describe("payday celebration", () => {
  const base = { userId: "u1", amount: 12000, payoutDate: "2026-03-20", today: "2026-03-20", lastCelebrated: null, busy: false };
  test("shows once, on payday, for a payout with pay", () => {
    expect(paydayCelebrationEligible(base)).toBe(true);
    expect(paydayCelebrationEligible({ ...base, lastCelebrated: "2026-02-20" })).toBe(true);
    expect(paydayCelebrationEligible({ ...base, lastCelebrated: "2026-03-20" })).toBe(false);
    expect(paydayCelebrationEligible({ ...base, amount: 0 })).toBe(false);
    expect(paydayCelebrationEligible({ ...base, today: "2026-03-19" })).toBe(false);
    expect(paydayCelebrationEligible({ ...base, busy: true })).toBe(false);
  });
});

describe("first shift", () => {
  test("is the first save only when nothing live exists and rows have loaded", () => {
    expect(isFirstShiftSave([], [])).toBe(true);
    expect(isFirstShiftSave([{ deleted_at: "2026-01-01" }], [])).toBe(true);
    expect(isFirstShiftSave([{ deleted_at: null }], [])).toBe(false);
    expect(isFirstShiftSave([], [{}])).toBe(false);
    expect(isFirstShiftSave(undefined, [])).toBe(false);
  });
});
