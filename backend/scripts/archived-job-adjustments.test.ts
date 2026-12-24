import { describe, expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";

// Payroll adjustments on an archived job's payout, run against the real functions in convex-test.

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
  const call = { expected_user_id: id, payroll_revision: PAYROLL };
  const addJob = async (name: string) =>
    (await as.mutation(api.jobs.insert, { row: { id: uuid(), name }, ...call })).row;
  const adjustment = (jobId?: string) => ({
    id: uuid(),
    amount: 500,
    currency: "kr",
    category: "bonus",
    tax_treatment: "gross_taxable",
    description: "Bonus",
    payout_date: "2026-12-20",
    ...(jobId === undefined ? {} : { job_id: jobId }),
  });
  const addAdjustment = (jobId?: string) => as.mutation(api.payrollAdjustments.insert, { row: adjustment(jobId), ...call });
  return { id, as, call, addJob, addAdjustment };
}

async function errorCode(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ConvexError) return (error.data as { code: string }).code;
    throw error;
  }
  throw new Error("expected a ConvexError");
}

describe("payroll adjustments and the job they point to", () => {
  test("an archived job takes a new adjustment and one moved to it", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t);
    const old = await a.addJob("Old");
    const archived = await a.as.mutation(api.jobs.update, {
      id: old.id,
      expected_revision: old.revision,
      set: { archived_at: new Date().toISOString() },
      ...a.call,
    });
    expect(archived.status).toBe("ok");

    const added = await a.addAdjustment(old.id);
    expect(added.status).toBe("ok");
    expect(added.row.job_id).toBe(old.id);

    const loose = await a.addAdjustment();
    const moved = await a.as.mutation(api.payrollAdjustments.update, {
      id: loose.row.id,
      expected_revision: loose.row.revision,
      set: { job_id: old.id },
      ...a.call,
    });
    expect(moved.status).toBe("ok");
    expect(moved.row!.job_id).toBe(old.id);

    const listed = (await a.as.query(api.payrollAdjustments.list, { payroll_revision: PAYROLL }))!;
    expect(listed.map((row) => row.job_id)).toEqual([old.id, old.id]);
  });

  test("a deleted job, another user's job and an unknown job are refused", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t);
    const b = await addUser(t);
    const gone = await a.addJob("Gone");
    const removed = await a.as.mutation(api.jobs.remove, { id: gone.id, expected_revision: gone.revision, ...a.call });
    expect(removed.status).toBe("ok");
    const theirs = await b.addJob("Theirs");
    // Archiving another user's job must not open it either.
    await b.as.mutation(api.jobs.update, {
      id: theirs.id,
      expected_revision: theirs.revision,
      set: { archived_at: new Date().toISOString() },
      ...b.call,
    });

    expect(await errorCode(a.addAdjustment(gone.id))).toBe("job_not_available");
    expect(await errorCode(a.addAdjustment(theirs.id))).toBe("job_not_available");
    expect(await errorCode(a.addAdjustment(uuid()))).toBe("job_not_available");

    const loose = await a.addAdjustment();
    const move = (jobId: string) =>
      a.as.mutation(api.payrollAdjustments.update, {
        id: loose.row.id,
        expected_revision: loose.row.revision,
        set: { job_id: jobId },
        ...a.call,
      });
    expect(await errorCode(move(gone.id))).toBe("job_not_available");
    expect(await errorCode(move(theirs.id))).toBe("job_not_available");
    const listed = (await a.as.query(api.payrollAdjustments.list, { payroll_revision: PAYROLL }))!;
    expect(listed.map((row) => row.job_id)).toEqual([undefined]);
  });

  test("an archived job still takes no shift, repeating shift or wage entry", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t);
    const old = await a.addJob("Old");
    await a.as.mutation(api.jobs.update, {
      id: old.id,
      expected_revision: old.revision,
      set: { archived_at: new Date().toISOString() },
      ...a.call,
    });

    expect(
      await errorCode(
        a.as.mutation(api.userShifts.insert, {
          row: { id: uuid(), job_id: old.id, shift_date: "2026-12-01", start_time: "09:00", end_time: "17:00" },
          ...a.call,
        }),
      ),
    ).toBe("job_not_available");
    expect(
      await errorCode(
        a.as.mutation(api.recurringShifts.insert, {
          row: { id: uuid(), job_id: old.id, start_time: "09:00", end_time: "17:00", repeat_interval_weeks: 0, selected_days: { "1": "2026-12-07" } },
          ...a.call,
        }),
      ),
    ).toBe("job_not_available");
    expect(
      await errorCode(
        a.as.mutation(api.wageSnapshots.insert, {
          row: { id: uuid(), job_id: old.id, hourly_wage: 200, supplements: { rules: [] }, overtime: {} },
          ...a.call,
        }),
      ),
    ).toBe("job_not_available");
  });
});
