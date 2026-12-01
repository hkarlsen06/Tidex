import { describe, expect, test } from "bun:test";
import type { MutationCtx } from "../convex/_generated/server";
import {
  needsReviewedPayroll,
  PAYROLL_REVISION,
  requirePayrollRevision,
} from "../convex/lib/payrollCompatibility";
import { syncedTable } from "../convex/lib/syncWrite";

test("older clients keep access to legacy wage snapshots", () => {
  const legacy = {
    hourly_wage: 195.04,
    supplements: {
      rules: [{ days: [1], from: "18:00", to: "21:00", rate: 22 }],
    },
    overtime: { retainSupplements: false },
  };
  expect(needsReviewedPayroll(legacy)).toBe(false);
  expect(() => requirePayrollRevision(undefined, legacy)).not.toThrow();
});

test("older clients cannot receive richer pay rules through sync or sharing", () => {
  for (const rich of [
    { supplements: { rules: [{ dates: ["2026-12-25"], rate: 100 }] } },
    { custom_supplements: { rules: [{ stackingGroup: "night", rate: 28 }] } },
    { overtime: { retainSupplements: true } },
    {
      overtime: {
        retainedSupplements: [
          { days: [1], from: "00:00", to: "24:00", rate: 20 },
        ],
      },
    },
    { overtime: { weeklyThresholdHours: 37.5, baseRate: 247.29 } },
    { overtime: { premiumBaseMultiplier: 1950 / 1850 } },
    { rules: [{ shiftStartDates: [], percent: 100 }] },
    { rules: [{ excludedShiftStartDates: ["2026-12-24"], rate: 58.04 }] },
  ]) {
    expect(() =>
      requirePayrollRevision(undefined, { snapshots: [rich] }),
    ).toThrow("payroll_update_required");
    expect(() =>
      requirePayrollRevision("2026-11", { snapshots: [rich] }),
    ).not.toThrow();
  }
});

/** A ctx.db over in-memory tables, enough for syncedTable's writes. */
function memoryDb(tables: Record<string, Record<string, unknown>[]>) {
  let nextId = 0;
  const all = () => Object.values(tables).flat();
  const db = {
    query: (table: string) => {
      const rows = () => (tables[table] ??= []);
      const filtered = (filters: [string, unknown][]) =>
        rows().filter((row) => filters.every(([key, value]) => row[key] === value));
      const reads = (filters: [string, unknown][]) => ({
        unique: async () => filtered(filters)[0] ?? null,
        collect: async () => filtered(filters),
      });
      return {
        ...reads([]),
        withIndex: (_index: string, range: (q: unknown) => unknown) => {
          const filters: [string, unknown][] = [];
          const q = { eq: (key: string, value: unknown) => (filters.push([key, value]), q) };
          range(q);
          return reads(filters);
        },
      };
    },
    insert: async (table: string, doc: Record<string, unknown>) => {
      const _id = `doc-${++nextId}`;
      (tables[table] ??= []).push({ ...doc, _id });
      return _id;
    },
    get: async (id: string) => all().find((row) => row._id === id) ?? null,
    patch: async (id: string, patch: Record<string, unknown>) => {
      const row = all().find((r) => r._id === id)!;
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined) delete row[key];
        else row[key] = value;
      }
    },
  };
  return { db } as unknown as MutationCtx;
}

describe("an older build saving a shift it has cached", () => {
  const shifts = syncedTable("user_shifts");
  const stored = (custom_supplements: unknown) => ({
    _id: "shift-doc",
    id: "shift-1",
    user_id: "user-1",
    job_id: "job-1",
    shift_date: "2026-12-05",
    start_time: "08:00",
    end_time: "16:00",
    custom_supplements,
    updated_at: "2026-11-30T00:00:00.000Z",
    revision: 7,
  });
  const grouped = {
    rules: [
      { from: "18:00", to: "24:00", rate: 28, stackingGroup: "evening" },
      { from: "18:00", to: "24:00", rate: 40, stackingGroup: "evening" },
    ],
  };
  const save = (ctx: MutationCtx, set: Record<string, unknown>, payroll_revision?: string) =>
    shifts.updateFor(ctx, "user-1", { id: "shift-1", expected_revision: 7, set, payroll_revision });

  test("is refused when the stored shift has newer pay rules, and the rules stay", async () => {
    for (const set of [
      { start_time: "09:00" },
      { start_time: "09:00", custom_supplements: { rules: grouped.rules.map(({ stackingGroup, ...rule }) => rule) } },
    ]) {
      const tables = { user_shifts: [stored(grouped)] };
      await expect(save(memoryDb(tables), set)).rejects.toThrow("payroll_update_required");
      expect(tables.user_shifts[0]).toEqual(stored(grouped));
    }
  });

  test("still saves a shift without newer pay rules", async () => {
    const legacy = { rules: [{ from: "18:00", to: "24:00", rate: 28 }] };
    const tables = { user_shifts: [stored(legacy)] };
    const result = await save(memoryDb(tables), { start_time: "09:00" });
    expect(result.status).toBe("ok");
    expect(tables.user_shifts[0]).toMatchObject({ start_time: "09:00", custom_supplements: legacy });
  });

  test("a current build edits the shift and keeps its stacking groups", async () => {
    const tables = { user_shifts: [stored(grouped)] };
    const result = await save(memoryDb(tables), { start_time: "09:00" }, PAYROLL_REVISION);
    expect(result.status).toBe("ok");
    expect(tables.user_shifts[0]).toMatchObject({ start_time: "09:00", custom_supplements: grouped });
  });
});
