import { describe, expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";

// userShifts.replaceOccurrence, the web app's edit of one recurring occurrence, in convex-test.

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

const PAYROLL = "2026-11";
const uuid = () => crypto.randomUUID();
type T = ReturnType<typeof convexTest>;

async function addUser(t: T) {
  const id = uuid();
  const clerk = `user_${id}`;
  await t.run(async (ctx) => {
    await ctx.db.insert("users", { id, clerk_user_id: clerk, created_at: new Date().toISOString(), revision: 1 });
  });
  const as = t.withIdentity({ subject: clerk, sid: `sess_${id}` });
  const job = uuid();
  await as.mutation(api.jobs.insert, { row: { id: job, name: "Café" }, expected_user_id: id, payroll_revision: PAYROLL });
  const pattern = uuid();
  await as.mutation(api.recurringShifts.insert, {
    row: {
      id: pattern,
      job_id: job,
      start_time: "08:00",
      end_time: "16:00",
      repeat_interval_weeks: 0,
      selected_days: { "1": "2026-12-07" },
      exclusions: ["2026-12-14"],
      date_specific_notes: { "2026-12-21": "Inventory", "2026-12-28": "Keep" },
    },
    expected_user_id: id,
    payroll_revision: PAYROLL,
  });
  return { id, as, job, pattern };
}

const replace = (
  user: Awaited<ReturnType<typeof addUser>>,
  date: string,
  row: Record<string, unknown>,
  extra: { note_from_pattern?: boolean; from_pattern?: ("job_id" | "start_time" | "end_time" | "custom_pause_windows" | "custom_supplements")[]; end_now?: boolean } = {},
) =>
  user.as.mutation(api.userShifts.replaceOccurrence, {
    expected_user_id: user.id,
    payroll_revision: PAYROLL,
    recurring_id: user.pattern,
    date,
    row: { job_id: user.job, shift_date: date, start_time: "09:00", end_time: "17:00", ...row } as never,
    ...extra,
  });

/** The code a refused call threw, or null when it went through. */
async function refusal(call: Promise<unknown>): Promise<string | null> {
  try {
    await call;
    return null;
  } catch (error) {
    return error instanceof ConvexError ? (error.data as { code: string }).code : String(error);
  }
}

const patternOf = async (user: Awaited<ReturnType<typeof addUser>>) =>
  (await user.as.query(api.recurringShifts.list, { payroll_revision: PAYROLL }))!.find((p) => p.id === user.pattern)!;
const shiftsOf = async (user: Awaited<ReturnType<typeof addUser>>) =>
  (await user.as.query(api.userShifts.list, { payroll_revision: PAYROLL }))!;

/** Another device's edit of the pattern. */
async function movePattern(user: Awaited<ReturnType<typeof addUser>>, set: Record<string, unknown>) {
  const pattern = await patternOf(user);
  await user.as.mutation(api.recurringShifts.update, {
    id: user.pattern,
    expected_revision: pattern.revision,
    expected_user_id: user.id,
    set,
    payroll_revision: PAYROLL,
  });
}

/** "End now" at `end` on an occurrence this tab still shows as 08:00-16:00. */
const endNow = (user: Awaited<ReturnType<typeof addUser>>, date: string, end: string, start = "08:00") =>
  replace(user, date, { id: uuid(), start_time: start, end_time: end }, { note_from_pattern: true, from_pattern: ["start_time", "job_id"], end_now: true });

describe("replacing a recurring occurrence with a stored shift", () => {
  test("stores the shift, excludes the date and drops only that date's note", async () => {
    const t = convexTest(schema, modules);
    const user = await addUser(t);
    const id = uuid();
    const result = await replace(user, "2026-12-21", { id, note: "Inventory" });
    expect(result.status).toBe("ok");
    expect((await shiftsOf(user)).map((s) => [s.id, s.start_time, s.note])).toEqual([[id, "09:00", "Inventory"]]);
    const pattern = await patternOf(user);
    expect(pattern.exclusions).toEqual(["2026-12-14", "2026-12-21"]);
    expect(pattern.date_specific_notes).toEqual({ "2026-12-28": "Keep" });
  });

  test("a retry with the same id changes nothing", async () => {
    const t = convexTest(schema, modules);
    const user = await addUser(t);
    const id = uuid();
    await replace(user, "2026-12-21", { id });
    const revision = (await patternOf(user)).revision;
    const again = await replace(user, "2026-12-21", { id });
    expect(again.status).toBe("exists");
    expect((await shiftsOf(user)).length).toBe(1);
    expect((await patternOf(user)).revision).toBe(revision);
  });

  test("a refused shift leaves the occurrence on the pattern", async () => {
    const t = convexTest(schema, modules);
    const user = await addUser(t);
    const before = await patternOf(user);
    expect(await refusal(replace(user, "2026-12-21", { id: uuid(), job_id: uuid() }))).toBe("job_not_available");
    expect(await shiftsOf(user)).toEqual([]);
    expect(await patternOf(user)).toEqual(before);
  });

  test("keeps exclusions another device added since", async () => {
    const t = convexTest(schema, modules);
    const user = await addUser(t);
    const pattern = await patternOf(user);
    await user.as.mutation(api.recurringShifts.update, {
      id: user.pattern,
      expected_revision: pattern.revision,
      expected_user_id: user.id,
      set: { exclusions: ["2026-12-14", "2027-01-04"] },
      payroll_revision: PAYROLL,
    });
    await replace(user, "2026-12-21", { id: uuid() });
    expect((await patternOf(user)).exclusions).toEqual(["2026-12-14", "2026-12-21", "2027-01-04"]);
  });

  test("another account's pattern is left alone", async () => {
    const t = convexTest(schema, modules);
    const owner = await addUser(t);
    const other = await addUser(t);
    const before = await patternOf(owner);
    const code = await refusal(
      other.as.mutation(api.userShifts.replaceOccurrence, {
        expected_user_id: other.id,
        payroll_revision: PAYROLL,
        recurring_id: owner.pattern,
        date: "2026-12-21",
        row: { id: uuid(), job_id: other.job, shift_date: "2026-12-21", start_time: "09:00", end_time: "17:00" },
      }),
    );
    expect(code).toBe("occurrence_gone");
    expect(await patternOf(owner)).toEqual(before);
    expect(await shiftsOf(other)).toEqual([]);
  });

  test("two tabs replacing the same occurrence leave one shift", async () => {
    const t = convexTest(schema, modules);
    const user = await addUser(t);
    const first = uuid();
    expect((await replace(user, "2026-12-21", { id: first })).status).toBe("ok");
    expect(await refusal(replace(user, "2026-12-21", { id: uuid(), start_time: "10:00" }))).toBe("occurrence_gone");
    expect((await shiftsOf(user)).map((s) => s.id)).toEqual([first]);
  });

  test("an occurrence another device excluded is not brought back", async () => {
    const t = convexTest(schema, modules);
    const user = await addUser(t);
    const pattern = await patternOf(user);
    await user.as.mutation(api.recurringShifts.update, {
      id: user.pattern,
      expected_revision: pattern.revision,
      expected_user_id: user.id,
      set: { exclusions: ["2026-12-14", "2026-12-21"] },
      payroll_revision: PAYROLL,
    });
    expect(await refusal(replace(user, "2026-12-21", { id: uuid() }))).toBe("occurrence_gone");
    expect(await shiftsOf(user)).toEqual([]);
  });

  test("a date the pattern does not put a shift on is refused", async () => {
    const t = convexTest(schema, modules);
    const user = await addUser(t);
    // A Tuesday, and a Monday before the pattern's first one.
    expect(await refusal(replace(user, "2026-12-22", { id: uuid() }))).toBe("occurrence_gone");
    expect(await refusal(replace(user, "2026-11-30", { id: uuid() }))).toBe("occurrence_gone");
    expect(await shiftsOf(user)).toEqual([]);
  });

  test("a deleted pattern's occurrence is refused", async () => {
    const t = convexTest(schema, modules);
    const user = await addUser(t);
    const pattern = await patternOf(user);
    await user.as.mutation(api.recurringShifts.remove, {
      id: user.pattern,
      expected_revision: pattern.revision,
      expected_user_id: user.id,
      payroll_revision: PAYROLL,
    });
    expect(await refusal(replace(user, "2026-12-21", { id: uuid() }))).toBe("occurrence_gone");
    expect(await shiftsOf(user)).toEqual([]);
  });

  test("an untouched note is the one the pattern holds when the shift saves", async () => {
    const t = convexTest(schema, modules);
    const user = await addUser(t);
    const pattern = await patternOf(user);
    await user.as.mutation(api.recurringShifts.update, {
      id: user.pattern,
      expected_revision: pattern.revision,
      expected_user_id: user.id,
      set: { date_specific_notes: { "2026-12-21": "Inventory, bring keys", "2026-12-28": "Keep" } },
      payroll_revision: PAYROLL,
    });
    // The tab still shows the note as it was before the other device's edit.
    await replace(user, "2026-12-21", { id: uuid(), note: "Inventory" }, { note_from_pattern: true });
    expect((await shiftsOf(user)).map((s) => s.note)).toEqual(["Inventory, bring keys"]);
    expect((await patternOf(user)).date_specific_notes).toEqual({ "2026-12-28": "Keep" });
  });

  test("an untouched note on a date without one stores no note", async () => {
    const t = convexTest(schema, modules);
    const user = await addUser(t);
    await replace(user, "2026-12-07", { id: uuid(), note: "Stale" }, { note_from_pattern: true });
    expect((await shiftsOf(user)).map((s) => s.note ?? null)).toEqual([null]);
  });

  test("times the edit left alone are the pattern's as the server has them", async () => {
    const t = convexTest(schema, modules);
    const user = await addUser(t);
    const pattern = await patternOf(user);
    // Another device moves the pattern's end while this tab edits only the start.
    await user.as.mutation(api.recurringShifts.update, {
      id: user.pattern,
      expected_revision: pattern.revision,
      expected_user_id: user.id,
      set: { end_time: "18:00" },
      payroll_revision: PAYROLL,
    });
    await replace(user, "2026-12-21", { id: uuid(), start_time: "10:00", end_time: "16:00" }, { from_pattern: ["job_id", "end_time"] });
    expect((await shiftsOf(user)).map((s) => `${s.start_time}-${s.end_time}`)).toEqual(["10:00-18:00"]);
  });

  test("a start taken from a pattern ending at midnight keeps the shift on its own day", async () => {
    const t = convexTest(schema, modules);
    const user = await addUser(t);
    const pattern = await patternOf(user);
    await user.as.mutation(api.recurringShifts.update, {
      id: user.pattern,
      expected_revision: pattern.revision,
      expected_user_id: user.id,
      set: { start_time: "18:00:00+00", end_time: "00:00:00+00" },
      payroll_revision: PAYROLL,
    });
    await replace(user, "2026-12-21", { id: uuid(), start_time: "08:00", end_time: "20:00" }, { from_pattern: ["job_id", "start_time"] });
    await replace(user, "2026-12-28", { id: uuid(), start_time: "19:00", end_time: "24:00" }, { from_pattern: ["job_id", "end_time"] });
    expect((await shiftsOf(user)).map((s) => `${s.shift_date} ${s.start_time}-${s.end_time}`)).toEqual([
      "2026-12-21 18:00-20:00",
      "2026-12-28 19:00-24:00",
    ]);
  });

  test("a time from the pattern that would wrap the edited shift past midnight is refused", async () => {
    const t = convexTest(schema, modules);
    const user = await addUser(t);
    const pattern = await patternOf(user);
    // This tab moves only the end to 15:00 while another device moves the pattern's start to 16:00.
    await user.as.mutation(api.recurringShifts.update, {
      id: user.pattern,
      expected_revision: pattern.revision,
      expected_user_id: user.id,
      set: { start_time: "16:00" },
      payroll_revision: PAYROLL,
    });
    const sent = { id: uuid(), start_time: "08:00", end_time: "15:00" };
    expect(await refusal(replace(user, "2026-12-21", sent, { from_pattern: ["job_id", "start_time"] }))).toBe("conflict");
    expect(await shiftsOf(user)).toEqual([]);
    expect((await patternOf(user)).exclusions).toEqual(["2026-12-14"]);
  });

  describe("a break and supplements set on that date alone", () => {
    const date = "2026-12-21";
    const breaks = { windows: [{ start: "12:00", end: "13:00" }] };
    const supplements = { rules: [{ from: "13:00", to: "15:00", rate: 50, isCustom: true }] };
    const setup = async () => {
      const t = convexTest(schema, modules);
      const user = await addUser(t);
      await movePattern(user, { date_specific_pause_windows: { [date]: breaks }, date_specific_supplements: { [date]: supplements } });
      return user;
    };

    test("go to the shift that replaces it", async () => {
      const user = await setup();
      await replace(user, date, { id: uuid(), end_time: "18:00" }, { from_pattern: ["job_id", "custom_pause_windows", "custom_supplements"] });
      expect((await shiftsOf(user))[0]).toMatchObject({ end_time: "18:00", custom_pause_windows: breaks, custom_supplements: supplements });
    });

    test("stay behind when the edit doesn't ask for them", async () => {
      const user = await setup();
      await replace(user, date, { id: uuid() }, { from_pattern: ["custom_pause_windows"] });
      const [shift] = await shiftsOf(user);
      expect(shift!.custom_pause_windows).toEqual(breaks);
      expect(shift!.custom_supplements ?? null).toBeNull();
    });

    test("another date gets neither", async () => {
      const user = await setup();
      await replace(user, "2026-12-28", { id: uuid() }, { from_pattern: ["custom_pause_windows", "custom_supplements"] });
      const [shift] = await shiftsOf(user);
      expect(shift!.custom_pause_windows ?? null).toBeNull();
      expect(shift!.custom_supplements ?? null).toBeNull();
    });
  });

  test("ending an occurrence now keeps the start and job another device moved it to", async () => {
    const t = convexTest(schema, modules);
    const user = await addUser(t);
    const job = uuid();
    await user.as.mutation(api.jobs.insert, { row: { id: job, name: "Library" }, expected_user_id: user.id, payroll_revision: PAYROLL });
    await movePattern(user, { start_time: "12:00", job_id: job });
    expect((await endNow(user, "2026-12-21", "14:00")).status).toBe("ok");
    expect((await shiftsOf(user)).map((s) => [`${s.start_time}-${s.end_time}`, s.job_id])).toEqual([["12:00-14:00", job]]);
  });

  test("ending an occurrence now is refused when another device moved it off that time", async () => {
    const t = convexTest(schema, modules);
    const user = await addUser(t);
    // The tab ends the 08:00-16:00 occurrence at 14:00, but the pattern now ends at 13:00.
    await movePattern(user, { end_time: "13:00" });
    expect(await refusal(endNow(user, "2026-12-21", "14:00"))).toBe("occurrence_gone");
    // Or it now starts at 15:00.
    await movePattern(user, { start_time: "15:00", end_time: "20:00" });
    expect(await refusal(endNow(user, "2026-12-21", "14:00"))).toBe("occurrence_gone");
    expect(await shiftsOf(user)).toEqual([]);
    expect((await patternOf(user)).exclusions).toEqual(["2026-12-14"]);
  });

  test("an overnight occurrence ended now after midnight saves, and at its end is refused", async () => {
    const t = convexTest(schema, modules);
    const user = await addUser(t);
    await movePattern(user, { start_time: "22:00", end_time: "06:00" });
    expect((await endNow(user, "2026-12-21", "00:00", "22:00")).status).toBe("ok");
    expect((await endNow(user, "2026-12-28", "05:59", "22:00")).status).toBe("ok");
    expect(await refusal(endNow(user, "2027-01-04", "06:00", "22:00"))).toBe("occurrence_gone");
    expect((await shiftsOf(user)).map((s) => `${s.shift_date} ${s.start_time}-${s.end_time}`)).toEqual([
      "2026-12-21 22:00-24:00",
      "2026-12-28 22:00-05:59",
    ]);
  });
});

// mcpShifts.updateShift, the AI assistant's edit of one date, follows the same rules.
describe("the assistant changing a date that has its own break and supplements", () => {
  const date = "2026-12-21";
  const breaks = { windows: [{ start: "12:00", end: "13:00" }] };
  const supplements = { rules: [{ from: "13:00", to: "15:00", rate: 50, isCustom: true }] };
  const change = async (args: { date?: string; end?: string; job?: string }) => {
    const t = convexTest(schema, modules);
    const user = await addUser(t);
    const shop = uuid();
    await user.as.mutation(api.jobs.insert, { row: { id: shop, name: "Shop" }, expected_user_id: user.id, payroll_revision: PAYROLL });
    // The assistant only saves shifts on jobs with pay.
    await t.run(async (ctx) => {
      for (const [index, job_id] of [user.job, shop].entries()) {
        await ctx.db.insert("wage_snapshots", { id: uuid(), user_id: user.id, job_id, hourly_wage: 200, supplements: null, overtime: null, updated_at: new Date().toISOString(), revision: index + 1 });
      }
    });
    const dated = { date_specific_pause_windows: { [date]: breaks }, date_specific_supplements: { [date]: supplements } };
    await movePattern(user, dated);
    await t.mutation(internal.mcpShifts.updateShift, { user_id: user.id, id: `recurring:${user.pattern}:${date}`, ...args });
    // replaceOccurrence leaves the date's entries on the pattern, where the exclusion makes them unused.
    expect(await patternOf(user)).toMatchObject({ exclusions: ["2026-12-14", date], ...dated });
    return (await shiftsOf(user))[0]!;
  };

  test("new times or a new day keep both", async () => {
    expect(await change({ end: "18:00" })).toMatchObject({ end_time: "18:00", custom_pause_windows: breaks, custom_supplements: supplements });
    expect(await change({ date: "2026-12-22" })).toMatchObject({ shift_date: "2026-12-22", custom_pause_windows: breaks, custom_supplements: supplements });
  });

  test("another job keeps the break and leaves the supplements", async () => {
    const shift = await change({ job: "Shop" });
    expect(shift.custom_pause_windows).toEqual(breaks);
    expect(shift.custom_supplements ?? null).toBeNull();
  });
});

// The web's withJob: supplements set on a shift replaced the old job's rules, so they don't follow it to another job.
describe("the assistant changing a one-off shift that has its own break and supplements", () => {
  const breaks = { windows: [{ start: "12:00", end: "13:00" }] };
  const supplements = { rules: [{ from: "13:00", to: "15:00", rate: 50, isCustom: true }] };
  const change = async (args: { end?: string; job?: string }) => {
    const t = convexTest(schema, modules);
    const user = await addUser(t);
    const shop = uuid();
    await user.as.mutation(api.jobs.insert, { row: { id: shop, name: "Shop" }, expected_user_id: user.id, payroll_revision: PAYROLL });
    // The assistant only saves shifts on jobs with pay.
    await t.run(async (ctx) => {
      for (const [index, job_id] of [user.job, shop].entries()) {
        await ctx.db.insert("wage_snapshots", { id: uuid(), user_id: user.id, job_id, hourly_wage: 200, supplements: null, overtime: null, updated_at: new Date().toISOString(), revision: index + 1 });
      }
    });
    const id = uuid();
    await user.as.mutation(api.userShifts.insert, {
      row: { id, job_id: user.job, shift_date: "2026-12-21", start_time: "08:00", end_time: "16:00", custom_pause_windows: breaks, custom_supplements: supplements },
      expected_user_id: user.id,
      payroll_revision: PAYROLL,
    });
    await t.mutation(internal.mcpShifts.updateShift, { user_id: user.id, id, ...args });
    return { shift: (await shiftsOf(user)).find((s) => s.id === id)!, user, shop };
  };

  test("another job keeps the break and drops the supplements", async () => {
    const { shift, shop } = await change({ job: "Shop" });
    expect(shift.job_id).toBe(shop);
    expect(shift.custom_pause_windows).toEqual(breaks);
    expect(shift.custom_supplements ?? null).toBeNull();
  });

  test("new times, or naming the job it is already on, keep both", async () => {
    expect((await change({ end: "18:00" })).shift).toMatchObject({ end_time: "18:00", custom_pause_windows: breaks, custom_supplements: supplements });
    expect((await change({ job: "Café", end: "17:00" })).shift).toMatchObject({ end_time: "17:00", custom_pause_windows: breaks, custom_supplements: supplements });
  });
});
