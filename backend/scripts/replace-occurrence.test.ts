import { describe, expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import { api } from "../convex/_generated/api";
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

const replace = (user: Awaited<ReturnType<typeof addUser>>, date: string, row: Record<string, unknown>) =>
  user.as.mutation(api.userShifts.replaceOccurrence, {
    expected_user_id: user.id,
    payroll_revision: PAYROLL,
    recurring_id: user.pattern,
    date,
    row: { job_id: user.job, shift_date: date, start_time: "09:00", end_time: "17:00", ...row } as never,
  });

const patternOf = async (user: Awaited<ReturnType<typeof addUser>>) =>
  (await user.as.query(api.recurringShifts.list, { payroll_revision: PAYROLL }))!.find((p) => p.id === user.pattern)!;
const shiftsOf = async (user: Awaited<ReturnType<typeof addUser>>) =>
  (await user.as.query(api.userShifts.list, { payroll_revision: PAYROLL }))!;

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
    let code: string | null = null;
    try {
      await replace(user, "2026-12-21", { id: uuid(), job_id: uuid() });
    } catch (error) {
      code = error instanceof ConvexError ? (error.data as { code: string }).code : null;
    }
    expect(code).toBe("job_not_available");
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
    await other.as.mutation(api.userShifts.replaceOccurrence, {
      expected_user_id: other.id,
      payroll_revision: PAYROLL,
      recurring_id: owner.pattern,
      date: "2026-12-21",
      row: { id: uuid(), job_id: other.job, shift_date: "2026-12-21", start_time: "09:00", end_time: "17:00" },
    });
    expect(await patternOf(owner)).toEqual(before);
  });
});
