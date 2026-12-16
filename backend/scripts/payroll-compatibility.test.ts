import { describe, expect, test } from "bun:test";
import type { MutationCtx } from "../convex/_generated/server";
import {
  PAYROLL_REVISION,
  requiredPayrollRevision,
  requirePayrollRevision,
} from "../convex/lib/payrollCompatibility";
import { syncedTable } from "../convex/lib/syncWrite";
import { wageSnapshotWrites } from "../convex/wageSnapshots";

test("older clients keep access to legacy wage snapshots", () => {
  const legacy = {
    hourly_wage: 195.04,
    supplements: {
      rules: [{ days: [1], from: "18:00", to: "21:00", rate: 22 }],
    },
    overtime: { retainSupplements: false },
  };
  expect(requiredPayrollRevision(legacy)).toBeUndefined();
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

test("2026-11 builds cannot receive local supplements or fixed-time breaks", () => {
  const local = {
    supplements: {
      rules: [
        { days: [7], from: "00:00", to: "24:00", rate: 115 },
        { days: [1, 2, 3, 4, 5, 6, 7], from: "00:00", to: "06:00", rate: 110, origin: "local" },
      ],
    },
  };
  const fixed = { break_method: "fixed_offset", break_offset_minutes: 120 };
  const daily = { overtime: { enabled: true, weeklyThresholdHours: 37.5, dailyThresholdHours: 9, rules: [] } };
  for (const row of [local, fixed, daily]) {
    expect(requiredPayrollRevision({ snapshots: [row] })).toBe("2026-12");
    for (const older of [undefined, "2026-11"]) {
      expect(() => requirePayrollRevision(older, { snapshots: [row] })).toThrow("payroll_update_required");
    }
    expect(() => requirePayrollRevision(PAYROLL_REVISION, { snapshots: [row] })).not.toThrow();
  }
  // The other break methods are unchanged, so 2026-11 builds keep them.
  expect(() =>
    requirePayrollRevision("2026-11", { snapshots: [{ break_method: "end_of_shift", break_offset_minutes: null }] }),
  ).not.toThrow();
});

test("older builds keep syncing an agreement entry the server gave its agreement's daily limit", () => {
  const overtime = (extra: Record<string, unknown>) => ({
    overtime: { enabled: true, weeklyThresholdHours: 37.5, dailyThresholdHours: 9, dailyThresholdFrom: "2016-04-01", rules: [], ...extra },
  });
  for (const older of [undefined, "2026-11"]) {
    expect(() => requirePayrollRevision(older, { snapshots: [overtime({ followsAgreement: true })] })).not.toThrow();
    // A daily limit the user set stays out of reach of builds that would drop it.
    expect(() => requirePayrollRevision(older, { snapshots: [overtime({ followsAgreement: false })] })).toThrow(
      "payroll_update_required",
    );
    // So does a start date older builds would drop, counting the limit on days before it.
    expect(() =>
      requirePayrollRevision(older, { snapshots: [overtime({ followsAgreement: false, dailyThresholdHours: undefined })] }),
    ).toThrow("payroll_update_required");
  }
});

test("a job needs the newest revision any of its rules needs", () => {
  const reviewed = { supplements: { rules: [{ stackingGroup: "night", rate: 28 }] } };
  expect(requiredPayrollRevision([reviewed])).toBe("2026-11");
  expect(requiredPayrollRevision([reviewed, { break_method: "fixed_offset" }])).toBe("2026-12");
  expect(() => requirePayrollRevision(undefined, [reviewed])).toThrow("payroll_update_required");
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
      // Filter expressions evaluate against one row: q.field reads it, the operators compare.
      const expression = (row: Record<string, unknown>) => ({
        field: (key: string) => row[key],
        eq: (a: unknown, b: unknown) => a === b,
        neq: (a: unknown, b: unknown) => a !== b,
        and: (...terms: unknown[]) => terms.every(Boolean),
      });
      const reads = (filters: [string, unknown][]) => ({
        unique: async () => filtered(filters)[0] ?? null,
        collect: async () => filtered(filters),
        filter: (predicate: (q: ReturnType<typeof expression>) => unknown) => ({
          first: async () => filtered(filters).find((row) => predicate(expression(row))) ?? null,
        }),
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

describe("an older build saving a shift for a job with a fixed-time break", () => {
  const shifts = syncedTable("user_shifts");
  const tables = () => ({
    user_shifts: [{
      _id: "shift-doc",
      id: "shift-1",
      user_id: "user-1",
      job_id: "job-1",
      shift_date: "2026-12-05",
      start_time: "08:00",
      end_time: "16:00",
      updated_at: "2026-11-30T00:00:00.000Z",
      revision: 3,
    }],
    wage_snapshots: [{
      _id: "wage-doc",
      id: "wage-1",
      user_id: "user-1",
      job_id: "job-1",
      from_date: "2026-01-01",
      hourly_wage: 200,
      break_method: "fixed_offset",
      break_offset_minutes: 120,
    }],
  });
  const save = (ctx: MutationCtx, payroll_revision?: string) =>
    shifts.updateFor(ctx, "user-1", { id: "shift-1", expected_revision: 3, set: { start_time: "09:00" }, payroll_revision });

  test("is refused on 2026-11, because it would price the break at the wrong time", async () => {
    const data = tables();
    await expect(save(memoryDb(data), "2026-11")).rejects.toThrow("payroll_update_required");
    expect(data.user_shifts[0].start_time).toBe("08:00");
  });

  test("saves on the current revision", async () => {
    const data = tables();
    expect((await save(memoryDb(data), PAYROLL_REVISION)).status).toBe("ok");
    expect(data.user_shifts[0].start_time).toBe("09:00");
  });
});

describe("the server keeps a fixed-time break valid", () => {
  const job = { _id: "job-doc", id: "job-1", user_id: "user-1", name: "Butikk", revision: 1 };
  const row = (fields: Record<string, unknown>) => ({
    id: "wage-1",
    job_id: "job-1",
    hourly_wage: 200,
    supplements: { rules: [] },
    break_enabled: true,
    break_threshold_hours: 5.5,
    break_deduction_minutes: 30,
    ...fields,
  });
  const insert = (tables: Record<string, Record<string, unknown>[]>, fields: Record<string, unknown>) =>
    wageSnapshotWrites.insert(memoryDb(tables), "user-1", { row: row(fields), payroll_revision: PAYROLL_REVISION });

  test("refuses a fixed break without a start, or one outside the editors' range", async () => {
    for (const offset of [undefined, -10, 721, 90.5]) {
      await expect(insert({ jobs: [job] }, { break_method: "fixed_offset", break_offset_minutes: offset })).rejects.toThrow("invalid_row");
    }
    const tables = { jobs: [job] };
    expect((await insert(tables, { break_method: "fixed_offset", break_offset_minutes: 720 })).status).toBe("ok");
  });

  test("refuses break settings the engines would read differently", async () => {
    for (const fields of [
      { break_threshold_hours: -1 },
      { break_threshold_hours: 25 },
      { break_deduction_minutes: 30.5 },
      { break_deduction_minutes: -5 },
    ]) {
      await expect(insert({ jobs: [job] }, fields)).rejects.toThrow("invalid_row");
    }
    // An older build may copy a value from outside today's editor range into a new entry.
    expect((await insert({ jobs: [job] }, { break_threshold_hours: 0, break_deduction_minutes: 0 })).status).toBe("ok");
  });

  test("refuses a daily overtime limit that would turn overtime off", async () => {
    const overtime = (daily: unknown) => ({ overtime: { enabled: true, weeklyThresholdHours: 37.5, rules: [], dailyThresholdHours: daily } });
    for (const daily of [0, -1, 24.5, "9"]) {
      await expect(insert({ jobs: [job] }, overtime(daily))).rejects.toThrow("invalid_row");
    }
    expect((await insert({ jobs: [job] }, overtime(9))).status).toBe("ok");
    expect((await insert({ jobs: [job] }, overtime(null))).status).toBe("ok");
  });

  test("refuses a daily limit start date the engines can't read", async () => {
    const overtime = (from: unknown) => ({ overtime: { enabled: true, weeklyThresholdHours: 37.5, rules: [], dailyThresholdHours: 9, dailyThresholdFrom: from } });
    for (const from of ["2026-02-30", "2026-4-01", 20260401, ""]) {
      await expect(insert({ jobs: [job] }, overtime(from))).rejects.toThrow("invalid_row");
    }
    expect((await insert({ jobs: [job] }, overtime("2026-04-01"))).status).toBe("ok");
  });

  test("keeps the agreement marker readable and off custom pay", async () => {
    const overtime = (followsAgreement: unknown) => ({ overtime: { enabled: true, weeklyThresholdHours: 37.5, rules: [], followsAgreement } });
    await expect(insert({ jobs: [job] }, { ...overtime("yes"), tariff_type_id: "hk_retail", wage_level: 1 })).rejects.toThrow("invalid_row");
    const agreement: Record<string, Record<string, unknown>[]> = { jobs: [job] };
    await insert(agreement, { ...overtime(true), tariff_type_id: "hk_retail", wage_level: 1 });
    expect(agreement.wage_snapshots[0]!.overtime).toHaveProperty("followsAgreement", true);
    const custom: Record<string, Record<string, unknown>[]> = { jobs: [job] };
    await insert(custom, overtime(true));
    expect(custom.wage_snapshots[0]!.overtime).not.toHaveProperty("followsAgreement");
  });

  test("an older build that switches an agreement entry to custom pay keeps syncing it", async () => {
    const tables: Record<string, Record<string, unknown>[]> = { jobs: [job] };
    const agreementOvertime = { enabled: true, weeklyThresholdHours: 37.5, rules: [], dailyThresholdHours: 9, dailyThresholdFrom: "2016-04-01", followsAgreement: true };
    await insert(tables, { overtime: agreementOvertime, tariff_type_id: "hk_retail", wage_level: 1 });
    const saved = tables.wage_snapshots[0]!;
    // The older build saw no daily limit, and sends only what changed.
    const result = await wageSnapshotWrites.update(memoryDb(tables), "user-1", {
      id: "wage-1",
      expected_revision: saved.revision as number,
      set: { hourly_wage: 210 },
      clear: ["tariff_type_id", "wage_level"],
      payroll_revision: "2026-11",
    });
    expect(result.status).toBe("ok");
    expect(tables.wage_snapshots[0]!.overtime).toEqual({ enabled: true, weeklyThresholdHours: 37.5, rules: [] });
    expect(() => requirePayrollRevision("2026-11", tables.wage_snapshots)).not.toThrow();
  });

  test("drops a leftover start when the method changes", async () => {
    const tables: Record<string, Record<string, unknown>[]> = { jobs: [job] };
    await insert(tables, { break_method: "proportional", break_offset_minutes: 120 });
    expect(tables.wage_snapshots[0]).not.toHaveProperty("break_offset_minutes");
    const fixedTables: Record<string, Record<string, unknown>[]> = { jobs: [job] };
    await insert(fixedTables, { break_method: "fixed_offset", break_offset_minutes: 120 });
    const saved = fixedTables.wage_snapshots[0]!;
    await wageSnapshotWrites.update(memoryDb(fixedTables), "user-1", {
      id: "wage-1",
      expected_revision: saved.revision as number,
      set: { break_method: "end_of_shift" },
      payroll_revision: PAYROLL_REVISION,
    });
    expect(fixedTables.wage_snapshots[0]).not.toHaveProperty("break_offset_minutes");
  });
});
