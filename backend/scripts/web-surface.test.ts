import { describe, expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";

// The web app's reads and uploads, run against the real functions in convex-test.

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

const PAYROLL = "2026-11";
const now = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();

type T = ReturnType<typeof convexTest>;

async function addUser(t: T, opts: { role?: "admin"; locale?: string } = {}) {
  const id = uuid();
  const clerk = `user_${id}`;
  await t.run(async (ctx) => {
    await ctx.db.insert("users", { id, clerk_user_id: clerk, created_at: now(), revision: 1, ...opts });
  });
  return { id, as: t.withIdentity({ subject: clerk, sid: `sess_${id}` }), clerk };
}

async function addSettings(t: T, userId: string) {
  await t.run(async (ctx) => {
    await ctx.db.insert("user_settings", {
      user_id: userId,
      monthly_goals_by_month: {},
      theme: "system",
      calendar_animation_style: "horizontal",
      calendar_content_color_style: "workplace",
      default_startup_tab: "home",
      show_dashboard_clock_buttons: true,
      ai_data_sharing_enabled: false,
      wagey_showcase_seen: false,
      updated_at: now(),
      revision: 1,
    });
  });
}

/** One live row in each synced table, plus one soft-deleted shift. */
async function seedOwnData(t: T, user: Awaited<ReturnType<typeof addUser>>) {
  const job = uuid();
  await user.as.mutation(api.jobs.insert, { row: { id: job, name: `Job of ${user.id}` }, expected_user_id: user.id, payroll_revision: PAYROLL });
  const shift = { id: uuid(), job_id: job, shift_date: "2026-12-01", start_time: "09:00", end_time: "17:00" };
  await user.as.mutation(api.userShifts.insert, { row: shift, expected_user_id: user.id, payroll_revision: PAYROLL });
  const gone = uuid();
  const removed = await user.as.mutation(api.userShifts.insert, {
    row: { ...shift, id: gone },
    expected_user_id: user.id,
    payroll_revision: PAYROLL,
  });
  await user.as.mutation(api.userShifts.remove, { id: gone, expected_revision: removed.row.revision, expected_user_id: user.id, payroll_revision: PAYROLL });
  await user.as.mutation(api.events.insert, {
    row: { id: uuid(), start_date: "2026-12-02", end_date: "2026-12-02", is_all_day: true, note: "Dentist" },
    expected_user_id: user.id,
    payroll_revision: PAYROLL,
  });
  await user.as.mutation(api.recurringShifts.insert, {
    row: { id: uuid(), job_id: job, start_time: "09:00", end_time: "17:00", repeat_interval_weeks: 0, selected_days: { "1": "2026-12-07" } },
    expected_user_id: user.id,
    payroll_revision: PAYROLL,
  });
  await user.as.mutation(api.wageSnapshots.insert, {
    row: { id: uuid(), job_id: job, hourly_wage: 200, supplements: { rules: [] }, overtime: {} },
    expected_user_id: user.id,
    payroll_revision: PAYROLL,
  });
  await user.as.mutation(api.payrollAdjustments.insert, {
    row: {
      id: uuid(),
      amount: 500,
      currency: "kr",
      category: "bonus",
      tax_treatment: "gross_taxable",
      description: "Bonus",
      payout_date: "2026-12-20",
    },
    expected_user_id: user.id,
    payroll_revision: PAYROLL,
  });
  await addSettings(t, user.id);
  await user.as.mutation(api.notificationPreferences.upsert, { expected_user_id: user.id });
  return { job, shift: shift.id, gone };
}

const lists = [
  api.jobs.list,
  api.userShifts.list,
  api.events.list,
  api.recurringShifts.list,
  api.wageSnapshots.list,
  api.payrollAdjustments.list,
] as const;

async function errorCode(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ConvexError) return (error.data as { code: string }).code;
    throw error;
  }
  throw new Error("expected a ConvexError");
}

describe("own-data reads", () => {
  test("each user sees only their own live rows", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t);
    const b = await addUser(t);
    const aRows = await seedOwnData(t, a);
    await seedOwnData(t, b);

    for (const list of lists) {
      const rows = (await a.as.query(list, { payroll_revision: PAYROLL }))!;
      expect(rows.length).toBe(1);
      expect(rows.every((row) => row.user_id === a.id && row.deleted_at === undefined)).toBe(true);
    }
    const shifts = (await a.as.query(api.userShifts.list, { payroll_revision: PAYROLL }))!;
    expect(shifts.map((s) => s.id)).toEqual([aRows.shift]);
    expect((await a.as.query(api.userSettings.mine, {}))!.user_id).toBe(a.id);
    expect((await a.as.query(api.notificationPreferences.mine, {}))!.user_id).toBe(a.id);
  });

  test("rows match what sync.pull returns", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t);
    await seedOwnData(t, a);
    const pulled = await a.as.query(api.sync.pull, { table: "jobs", after: 0, payroll_revision: PAYROLL });
    expect(await a.as.query(api.jobs.list, { payroll_revision: PAYROLL })).toEqual(pulled.rows);
    const settings = await a.as.query(api.sync.pull, { table: "user_settings", after: 0 });
    expect(await a.as.query(api.userSettings.mine, {})).toEqual(settings.rows[0]);
  });

  test("reads are null before the viewer exists, not an error", async () => {
    const t = convexTest(schema, modules);
    const stranger = t.withIdentity({ subject: "user_without_row" });
    for (const list of lists) {
      expect(await stranger.query(list, { payroll_revision: PAYROLL })).toBeNull();
      expect(await t.query(list, { payroll_revision: PAYROLL })).toBeNull();
    }
    expect(await stranger.query(api.userSettings.mine, {})).toBeNull();
    expect(await stranger.query(api.notificationPreferences.mine, {})).toBeNull();
  });

  test("an impersonating admin reads the target's rows, only from the session that started it", async () => {
    const t = convexTest(schema, modules);
    const admin = await addUser(t, { role: "admin" });
    const target = await addUser(t);
    await seedOwnData(t, admin);
    const targetRows = await seedOwnData(t, target);
    await t.run(async (ctx) => {
      await ctx.db.insert("impersonation_sessions", {
        id: uuid(),
        admin_user_id: admin.id,
        target_user_id: target.id,
        reason: "support case",
        created_at: now(),
        expires_at: new Date(Date.now() + 3_600_000).toISOString(),
        clerk_session_id: `sess_${admin.id}`,
      });
    });
    const jobs = (await admin.as.query(api.jobs.list, { payroll_revision: PAYROLL }))!;
    expect(jobs.map((j) => j.id)).toEqual([targetRows.job]);
    expect((await admin.as.query(api.userSettings.mine, {}))!.user_id).toBe(target.id);

    const otherDevice = t.withIdentity({ subject: admin.clerk, sid: "sess_other" });
    const own = (await otherDevice.query(api.jobs.list, { payroll_revision: PAYROLL }))!;
    expect(own.every((j) => j.user_id === admin.id)).toBe(true);
  });

  test("a stale bundle gets payroll_update_required for reviewed pay rules", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t);
    const job = uuid();
    await a.as.mutation(api.jobs.insert, { row: { id: job, name: "Shop" }, expected_user_id: a.id, payroll_revision: PAYROLL });
    await a.as.mutation(api.wageSnapshots.insert, {
      row: { id: uuid(), job_id: job, hourly_wage: 200, supplements: { rules: [{ dates: ["2026-12-25"], rate: 100 }] }, overtime: {} },
      expected_user_id: a.id,
      payroll_revision: PAYROLL,
    });
    expect(await errorCode(a.as.query(api.wageSnapshots.list, { payroll_revision: "2026-05" }))).toBe("payroll_update_required");
    expect((await a.as.query(api.wageSnapshots.list, { payroll_revision: PAYROLL }))!.length).toBe(1);
  });

  test("jobs come in the app's order, archived included", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t, { locale: "nb" });
    const add = (name: string, sort_order: number, archived = false) =>
      a.as.mutation(api.jobs.insert, {
        row: { id: uuid(), name, sort_order, ...(archived ? { archived_at: now() } : {}) },
        expected_user_id: a.id,
        payroll_revision: PAYROLL,
      });
    await add("Ørsta kafé", 0);
    await add("job 10", 0);
    await add("Job 2", 0);
    await add("Zebra", -1);
    await add("Archived", 1, true);
    const names = (await a.as.query(api.jobs.list, { payroll_revision: PAYROLL }))!.map((j) => j.name);
    expect(names).toEqual(["Zebra", "Job 2", "job 10", "Ørsta kafé", "Archived"]);
  });
});

describe("userShifts.insertMany", () => {
  test("inserts like insert and reports each row in input order", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t);
    const job = uuid();
    await a.as.mutation(api.jobs.insert, { row: { id: job, name: "Shop" }, expected_user_id: a.id, payroll_revision: PAYROLL });
    const row = (date: string) => ({ id: uuid(), job_id: job, shift_date: date, start_time: "09:00", end_time: "17:00" });
    const first = row("2026-12-01");
    const second = row("2026-12-02");
    const result = await a.as.mutation(api.userShifts.insertMany, {
      expected_user_id: a.id,
      payroll_revision: PAYROLL,
      rows: [first, second, first],
    });
    expect(result.map((r) => [r.status, r.row.id])).toEqual([
      ["ok", first.id],
      ["ok", second.id],
      ["exists", first.id],
    ]);
    expect((await a.as.query(api.userShifts.list, { payroll_revision: PAYROLL }))!.length).toBe(2);
  });

  test("a full import by someone with many friends fits Convex's limits and queues one push each", async () => {
    const t = convexTest({ schema, modules, transactionLimits: true });
    const a = await addUser(t);
    const friends = await Promise.all(Array.from({ length: 14 }, () => addUser(t)));
    await t.run(async (ctx) => {
      for (const friend of friends) {
        const share = { show_earnings: false, blocked: false, muted: false, owner_muted: false, hidden: false };
        await ctx.db.insert("shift_shares", { id: uuid(), owner_id: a.id, viewer_id: friend.id, ...share, created_at: now(), revision: 1 });
      }
    });
    const job = uuid();
    await a.as.mutation(api.jobs.insert, { row: { id: job, name: "Shop" }, expected_user_id: a.id, payroll_revision: PAYROLL });
    const rows = Array.from({ length: 200 }, (_, i) => ({
      id: uuid(),
      job_id: job,
      shift_date: new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10),
      start_time: "09:00",
      end_time: "17:00",
    }));
    const importRows = () => a.as.mutation(api.userShifts.insertMany, { expected_user_id: a.id, payroll_revision: PAYROLL, rows });
    const queued = async () =>
      (await t.run((ctx) => ctx.db.query("notifications_outbox").collect())).map((n) => [n.recipient_id, n.status, n.data_payload.shift_count]);

    await importRows();
    const each = (status: string, count: number) => friends.map((f) => [f.id, status, count]).sort();
    expect((await queued()).sort()).toEqual(each("pending", 200));
    // The reply can get lost, and the web app then sends the same rows again.
    await importRows();
    expect((await queued()).sort()).toEqual(each("pending", 200));

    await t.run(async (ctx) => {
      const row = await ctx.db.query("jobs").first();
      await ctx.db.patch(row!._id, { archived_at: now(), is_default: false });
    });
    const { confirmation_token } = await a.as.mutation(api.jobs.deleteArchived, { job_id: job });
    await a.as.mutation(api.jobs.deleteArchived, { job_id: job, confirmation_token });
    expect((await queued()).sort()).toEqual(each("skipped", 0));
  });

  test("rejects the whole batch on a bad row, a foreign id, the wrong user or too many rows", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t);
    const b = await addUser(t);
    const job = uuid();
    await a.as.mutation(api.jobs.insert, { row: { id: job, name: "Shop" }, expected_user_id: a.id, payroll_revision: PAYROLL });
    const row = () => ({ id: uuid(), job_id: job, shift_date: "2026-12-01", start_time: "09:00", end_time: "17:00" });
    const call = (as: typeof a.as, expected: string, rows: ReturnType<typeof row>[]) =>
      as.mutation(api.userShifts.insertMany, { expected_user_id: expected, payroll_revision: PAYROLL, rows });

    expect(await errorCode(call(a.as, a.id, [row(), { ...row(), shift_date: "2026-02-30" }]))).toBe("invalid_row");
    expect(await errorCode(call(b.as, b.id, [row()]))).toBe("job_not_available");
    expect(await errorCode(call(a.as, b.id, [row()]))).toBe("wrong_user");
    expect(await errorCode(call(a.as, a.id, Array.from({ length: 201 }, row)))).toBe("invalid");
    const taken = row();
    await call(a.as, a.id, [taken]);
    const bJob = uuid();
    await b.as.mutation(api.jobs.insert, { row: { id: bJob, name: "B" }, expected_user_id: b.id, payroll_revision: PAYROLL });
    expect(await errorCode(call(b.as, b.id, [{ ...taken, job_id: bJob }]))).toBe("id_taken");
    expect((await a.as.query(api.userShifts.list, { payroll_revision: PAYROLL }))!.length).toBe(1);
  });
});

describe("wageSnapshots.applyChange", () => {
  // A raise from January, with a February entry that still has the old wage and its own tax.
  async function setup() {
    const t = convexTest(schema, modules);
    const a = await addUser(t);
    const job = uuid();
    const jobRow = await a.as.mutation(api.jobs.insert, {
      row: { id: job, name: "Shop", payroll_day: 15 },
      expected_user_id: a.id,
      payroll_revision: PAYROLL,
    });
    const snapshot = (from_date: string | undefined, tax_percentage: number) => ({
      id: uuid(),
      job_id: job,
      hourly_wage: 200,
      supplements: { rules: [] },
      overtime: {},
      tax_enabled: true,
      tax_percentage,
      ...(from_date ? { from_date } : {}),
    });
    const baseline = await a.as.mutation(api.wageSnapshots.insert, { row: snapshot(undefined, 20), expected_user_id: a.id, payroll_revision: PAYROLL });
    const february = await a.as.mutation(api.wageSnapshots.insert, {
      row: snapshot("2027-02-01", 30),
      expected_user_id: a.id,
      payroll_revision: PAYROLL,
    });
    const raise = (februaryRevision: number, februaryTax = 30) => ({
      expected_user_id: a.id,
      payroll_revision: PAYROLL,
      job_id: job,
      planned_over: [
        { id: baseline.row.id, revision: baseline.row.revision },
        { id: february.row.id, revision: februaryRevision },
      ],
      snapshots: [
        { kind: "insert" as const, row: { ...snapshot("2027-01-01", 20), hourly_wage: 250 } },
        { kind: "update" as const, id: february.row.id, expected_revision: februaryRevision, set: { hourly_wage: 250, tax_percentage: februaryTax } },
      ],
      job: { id: job, expected_revision: jobRow.row.revision, set: { payroll_day: 20, half_tax_month: 11 } },
    });
    const state = async () => {
      const saved = (await a.as.query(api.jobs.list, { payroll_revision: PAYROLL }))![0]!;
      return {
        wages: (await a.as.query(api.wageSnapshots.list, { payroll_revision: PAYROLL }))!.map((s) => [s.from_date ?? null, s.hourly_wage]),
        payday: saved.payroll_day,
        halfTaxMonth: saved.half_tax_month ?? null,
      };
    };
    return { t, a, snapshot, baseline, february, raise, state };
  }

  test("saves the new entry, the carried-forward one, the payday and the half-tax month together", async () => {
    const { a, february, raise, state } = await setup();
    expect(await a.as.mutation(api.wageSnapshots.applyChange, raise(february.row.revision))).toEqual({ status: "ok" });
    expect(await state()).toEqual({
      wages: [
        [null, 200],
        ["2027-01-01", 250],
        ["2027-02-01", 250],
      ],
      payday: 20,
      halfTaxMonth: 11,
    });
  });

  test("saves nothing when a later write is stale or breaks a rule, so a retry plans the whole change", async () => {
    const { a, february, raise, state } = await setup();
    const before = await state();
    // Another device edits February after the plan was made.
    await a.as.mutation(api.wageSnapshots.update, {
      id: february.row.id,
      expected_revision: february.row.revision,
      expected_user_id: a.id,
      set: { break_deduction_minutes: 45 },
      payroll_revision: PAYROLL,
    });
    expect(await a.as.mutation(api.wageSnapshots.applyChange, raise(february.row.revision))).toMatchObject({ status: "conflict" });
    expect(await state()).toEqual(before);

    const current = (await a.as.query(api.wageSnapshots.list, { payroll_revision: PAYROLL }))!.find((s) => s.id === february.row.id)!;
    expect(await errorCode(a.as.mutation(api.wageSnapshots.applyChange, raise(current.revision, 150)))).toBe("invalid_row");
    expect(await state()).toEqual(before);
  });

  test("refuses a plan made before another device added or removed an entry of the job, and returns the entries to plan again", async () => {
    const { a, snapshot, baseline, february, raise, state } = await setup();
    const before = await state();
    // The web planned a January raise when the job had only its baseline. Since then another
    // device added February, which still has the old wage, so the plan carries nothing to it.
    const overBaseline = { ...raise(february.row.revision), planned_over: [{ id: baseline.row.id, revision: baseline.row.revision }] };
    overBaseline.snapshots = overBaseline.snapshots.slice(0, 1);
    const reply = await a.as.mutation(api.wageSnapshots.applyChange, overBaseline);
    expect(reply.status).toBe("conflict");
    expect(reply.status === "conflict" && reply.snapshots.map((s) => [s.id, s.revision])).toEqual([
      [baseline.row.id, baseline.row.revision],
      [february.row.id, february.row.revision],
    ]);
    expect(await state()).toEqual(before);

    // Another device removed an entry the plan saw.
    const march = await a.as.mutation(api.wageSnapshots.insert, { row: snapshot("2027-03-01", 30), expected_user_id: a.id, payroll_revision: PAYROLL });
    await a.as.mutation(api.wageSnapshots.remove, { id: march.row.id, expected_revision: march.row.revision, expected_user_id: a.id, payroll_revision: PAYROLL });
    const overMarch = raise(february.row.revision);
    overMarch.planned_over.push({ id: march.row.id, revision: march.row.revision });
    expect((await a.as.mutation(api.wageSnapshots.applyChange, overMarch)).status).toBe("conflict");
    expect(await state()).toEqual(before);
  });

  test("refuses the wrong user and another user's rows", async () => {
    const { t, a, february, raise, state } = await setup();
    const b = await addUser(t);
    const before = await state();
    expect(await errorCode(a.as.mutation(api.wageSnapshots.applyChange, { ...raise(february.row.revision), expected_user_id: b.id }))).toBe(
      "wrong_user",
    );
    const { job_id, snapshots } = raise(february.row.revision);
    expect(
      await errorCode(
        b.as.mutation(api.wageSnapshots.applyChange, { expected_user_id: b.id, payroll_revision: PAYROLL, job_id, planned_over: [], snapshots: [snapshots[1]!] }),
      ),
    ).toBe("conflict");
    expect(await state()).toEqual(before);
  });
});

describe("jobs.setDefault", () => {
  test("moves the default in one call and refuses a job that isn't live", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t);
    await addSettings(t, a.id);
    const add = (name: string, extra: Record<string, unknown> = {}) =>
      a.as.mutation(api.jobs.insert, { row: { id: uuid(), name, payroll_day: 10, ...extra }, expected_user_id: a.id, payroll_revision: PAYROLL });
    await add("Cafe", { is_default: true, payroll_day: 20 });
    const shop = await add("Shop");
    const archived = await add("Old", { archived_at: now() });
    const defaults = async () =>
      (await a.as.query(api.jobs.list, { payroll_revision: PAYROLL }))!.filter((job) => job.is_default).map((job) => job.name);
    const setDefault = (id: string) => a.as.mutation(api.jobs.setDefault, { expected_user_id: a.id, id, payroll_revision: PAYROLL });

    await setDefault(shop.row.id);
    expect(await defaults()).toEqual(["Shop"]);
    expect((await a.as.query(api.userSettings.mine, {}))!.payroll_day).toBe(10);

    expect(await errorCode(setDefault(archived.row.id))).toBe("job_not_available");
    expect(await errorCode(setDefault(uuid()))).toBe("job_not_available");
    expect(await defaults()).toEqual(["Shop"]);
  });
});

async function addDirectThread(t: T, a: string, b: string) {
  const threadId = uuid();
  await t.run(async (ctx) => {
    await ctx.db.insert("threads", { id: threadId, kind: "direct", metadata: {}, last_message_at: now(), created_at: now(), revision: 1 });
    const [low, high] = [a, b].sort();
    await ctx.db.insert("direct_threads", { thread_id: threadId, user_low_id: low, user_high_id: high, created_at: now() });
    for (const user of [a, b]) {
      await ctx.db.insert("thread_memberships", { thread_id: threadId, user_id: user, role: "member", status: "active", joined_at: now(), revision: 1 });
    }
  });
  return threadId;
}

const store = (t: T, bytes: number, type: string) =>
  t.run(async (ctx) => await ctx.storage.store(new Blob([new Uint8Array(bytes)], { type })));
const fileExists = (t: T, id: Id<"_storage">) => t.run(async (ctx) => (await ctx.db.system.get(id)) !== null);

describe("attachment uploads", () => {
  async function setup() {
    const t = convexTest(schema, modules);
    const a = await addUser(t);
    const b = await addUser(t);
    const thread = await addDirectThread(t, a.id, b.id);
    return { t, a, b, thread };
  }

  test("a recorded upload can be sent, and a retry returns the same result", async () => {
    const { t, a, thread } = await setup();
    const { intent_id, upload_url } = await a.as.mutation(api.attachments.generateUploadUrl, { expected_user_id: a.id, thread_id: thread });
    expect(upload_url).toStartWith("https://");
    const file = await store(t, 1000, "image/jpeg");
    const args = { expected_user_id: a.id, intent_id, storage_id: file };
    // The type and size are the stored ones, which send checks.
    const stored = { storageId: file, mime_type: "image/jpeg", byte_size: 1000 };
    expect(await a.as.mutation(api.attachments.record, args)).toEqual(stored);
    expect(await a.as.mutation(api.attachments.record, args)).toEqual(stored);
    const message = await a.as.mutation(api.messages.send, {
      thread_id: thread,
      client_id: uuid(),
      attachments: [{ attachment_id: uuid(), storage_id: file, mime_type: "image/jpeg", byte_size: 1000 }],
    });
    expect(message.attachments.length).toBe(1);
  });

  test("only members who may post get an upload URL", async () => {
    const { t, a, b } = await setup();
    const c = await addUser(t);
    const theirs = await addDirectThread(t, b.id, c.id);
    expect(await errorCode(a.as.mutation(api.attachments.generateUploadUrl, { expected_user_id: a.id, thread_id: theirs }))).toBe(
      "posting_not_allowed",
    );
    expect(await errorCode(a.as.mutation(api.attachments.generateUploadUrl, { expected_user_id: b.id, thread_id: theirs }))).toBe(
      "wrong_user",
    );
  });

  test("foreign, used, expired and late intents are refused without deleting the file", async () => {
    const { t, a, b, thread } = await setup();
    const open = (user: typeof a) =>
      user.as.mutation(api.attachments.generateUploadUrl, { expected_user_id: user.id, thread_id: thread });

    const bIntent = (await open(b)).intent_id;
    const file = await store(t, 1000, "image/png");
    expect(await errorCode(a.as.mutation(api.attachments.record, { expected_user_id: a.id, intent_id: bIntent, storage_id: file }))).toBe(
      "invalid_intent",
    );

    const used = (await open(a)).intent_id;
    const usedFile = await store(t, 1000, "image/png");
    await a.as.mutation(api.attachments.record, { expected_user_id: a.id, intent_id: used, storage_id: usedFile });
    expect(await errorCode(a.as.mutation(api.attachments.record, { expected_user_id: a.id, intent_id: used, storage_id: file }))).toBe(
      "intent_used",
    );

    const expired = (await open(a)).intent_id;
    await t.run(async (ctx) => {
      await ctx.db.patch(expired, { created_at: new Date(Date.now() - 16 * 60_000).toISOString() });
    });
    const fresh = await store(t, 1000, "image/png");
    expect(await errorCode(a.as.mutation(api.attachments.record, { expected_user_id: a.id, intent_id: expired, storage_id: fresh }))).toBe(
      "intent_expired",
    );

    // A file stored before the intent was made can't come from the intent's URL.
    await Bun.sleep(5);
    const late = (await open(a)).intent_id;
    expect(await errorCode(a.as.mutation(api.attachments.record, { expected_user_id: a.id, intent_id: late, storage_id: file }))).toBe(
      "invalid_intent",
    );

    expect(await fileExists(t, file)).toBe(true);
    expect(await fileExists(t, fresh)).toBe(true);
  });

  test("a file something already uses is refused and kept", async () => {
    const { t, a, b, thread } = await setup();
    const intent = await a.as.mutation(api.attachments.generateUploadUrl, { expected_user_id: a.id, thread_id: thread });
    const theirs = await store(t, 1000, "image/png");
    await t.mutation(internal.messages.recordUpload, { storage_id: theirs, user_id: b.id, thread_id: thread });
    expect(
      await errorCode(a.as.mutation(api.attachments.record, { expected_user_id: a.id, intent_id: intent.intent_id, storage_id: theirs })),
    ).toBe("storage_in_use");
    expect(await fileExists(t, theirs)).toBe(true);

    await addSettings(t, b.id);
    const picture = await b.as.mutation(api.userSettings.generateProfilePictureUploadUrl, { expected_user_id: b.id });
    const pictureFile = await store(t, 1000, "image/png");
    await b.as.mutation(api.userSettings.setProfilePicture, { expected_user_id: b.id, intent_id: picture.intent_id, storage_id: pictureFile });
    expect(
      await errorCode(a.as.mutation(api.attachments.record, { expected_user_id: a.id, intent_id: intent.intent_id, storage_id: pictureFile })),
    ).toBe("storage_in_use");
    expect(await fileExists(t, pictureFile)).toBe(true);
  });

  test("an oversized or non-image file is deleted and reported", async () => {
    const { t, a, thread } = await setup();
    const open = async () =>
      (await a.as.mutation(api.attachments.generateUploadUrl, { expected_user_id: a.id, thread_id: thread })).intent_id;
    const bigIntent = await open();
    const big = await store(t, 5 * 1024 * 1024 + 1, "image/jpeg");
    expect(await a.as.mutation(api.attachments.record, { expected_user_id: a.id, intent_id: bigIntent, storage_id: big })).toEqual({
      error: "file_too_large",
    });
    expect(await fileExists(t, big)).toBe(false);
    const textIntent = await open();
    const text = await store(t, 100, "text/html");
    expect(await a.as.mutation(api.attachments.record, { expected_user_id: a.id, intent_id: textIntent, storage_id: text })).toEqual({
      error: "unsupported_file_type",
    });
    expect(await fileExists(t, text)).toBe(false);
  });

  test("open intents are rate limited per user", async () => {
    const { a, b, thread } = await setup();
    for (let i = 0; i < 60; i++) {
      await a.as.mutation(api.attachments.generateUploadUrl, { expected_user_id: a.id, thread_id: thread });
    }
    expect(await errorCode(a.as.mutation(api.attachments.generateUploadUrl, { expected_user_id: a.id, thread_id: thread }))).toBe(
      "rate_limited",
    );
    await b.as.mutation(api.attachments.generateUploadUrl, { expected_user_id: b.id, thread_id: thread });
  });

  test("used intents count toward the hourly limit", async () => {
    const { t, a, thread } = await setup();
    for (let i = 0; i < 60; i++) {
      const { intent_id } = await a.as.mutation(api.attachments.generateUploadUrl, { expected_user_id: a.id, thread_id: thread });
      await t.run(async (ctx) => {
        await ctx.db.patch(intent_id, { used_at: now() });
      });
    }
    expect(await errorCode(a.as.mutation(api.attachments.generateUploadUrl, { expected_user_id: a.id, thread_id: thread }))).toBe(
      "rate_limited",
    );
  });

  test("recorded images that were never sent are capped", async () => {
    const { t, a, thread } = await setup();
    for (let i = 0; i < 20; i++) {
      const { intent_id } = await a.as.mutation(api.attachments.generateUploadUrl, { expected_user_id: a.id, thread_id: thread });
      const file = await store(t, 1000, "image/jpeg");
      await a.as.mutation(api.attachments.record, { expected_user_id: a.id, intent_id, storage_id: file });
    }
    expect(await errorCode(a.as.mutation(api.attachments.generateUploadUrl, { expected_user_id: a.id, thread_id: thread }))).toBe(
      "rate_limited",
    );
  });

  test("the hourly purge drops intents older than an hour", async () => {
    const { t, a, thread } = await setup();
    const old = (await a.as.mutation(api.attachments.generateUploadUrl, { expected_user_id: a.id, thread_id: thread })).intent_id;
    const recent = (await a.as.mutation(api.attachments.generateUploadUrl, { expected_user_id: a.id, thread_id: thread })).intent_id;
    await t.run(async (ctx) => {
      await ctx.db.patch(old, { created_at: new Date(Date.now() - 61 * 60_000).toISOString() });
    });
    await t.mutation(internal.maintenance.purgeStaleMessagingRows, {});
    expect(await t.run(async (ctx) => [await ctx.db.get(old), await ctx.db.get(recent)].map((i) => i !== null))).toEqual([false, true]);
  });

  test("attachment bytes follow the download route's access rule on every call", async () => {
    const { t, a, b, thread } = await setup();
    const { intent_id } = await a.as.mutation(api.attachments.generateUploadUrl, { expected_user_id: a.id, thread_id: thread });
    const file = await store(t, 1000, "image/webp");
    await a.as.mutation(api.attachments.record, { expected_user_id: a.id, intent_id, storage_id: file });
    const message = await a.as.mutation(api.messages.send, {
      thread_id: thread,
      client_id: uuid(),
      attachments: [{ attachment_id: uuid(), storage_id: file, mime_type: "image/webp", byte_size: 1000 }],
    });
    const attachment_id = message.attachments[0].id;
    const read = (who: { as: T }) => who.as.action(api.messages.attachmentBytes, { attachment_id });
    const got = await read(b);
    expect([got?.bytes.byteLength, got?.type]).toEqual([1000, "image/webp"]);

    const admin = await addUser(t, { role: "admin" });
    expect(await read(admin)).toBeNull();
    expect(await t.action(api.messages.attachmentBytes, { attachment_id })).toBeNull();
    await t.run(async (ctx) => {
      await ctx.db.insert("abuse_reports", {
        id: uuid(),
        reporter_user_id: b.id,
        reported_user_id: a.id,
        thread_id: thread,
        reason: "spam",
        status: "open",
        created_at: now(),
      });
    });
    expect((await read(admin))?.bytes.byteLength).toBe(1000);

    // Losing access ends reads at once, with no URL left to keep using.
    await t.run(async (ctx) => {
      const member = await ctx.db
        .query("thread_memberships")
        .filter((q) => q.and(q.eq(q.field("thread_id"), thread), q.eq(q.field("user_id"), b.id)))
        .unique();
      await ctx.db.patch(member!._id, { status: "left" });
    });
    expect(await read(b)).toBeNull();
  });
});

describe("profile picture uploads", () => {
  test("sets the picture with the route's checks and replaces the old file", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t);
    expect(await errorCode(a.as.mutation(api.userSettings.generateProfilePictureUploadUrl, { expected_user_id: a.id }))).toBe(
      "not_found",
    );
    await addSettings(t, a.id);
    const set = async (bytes: number, type: string) => {
      const { intent_id } = await a.as.mutation(api.userSettings.generateProfilePictureUploadUrl, { expected_user_id: a.id });
      const file = await store(t, bytes, type);
      return { file, intent_id, result: await a.as.mutation(api.userSettings.setProfilePicture, { expected_user_id: a.id, intent_id, storage_id: file }) };
    };

    const first = await set(1000, "image/heic");
    expect(first.result).toEqual({ url: expect.stringMatching(/^https:\/\//) });
    expect((await a.as.query(api.userSettings.mine, {}))!.profile_picture_url).toBe((first.result as { url: string }).url);
    const retry = await a.as.mutation(api.userSettings.setProfilePicture, {
      expected_user_id: a.id,
      intent_id: first.intent_id,
      storage_id: first.file,
    });
    expect(retry).toEqual(first.result);

    const second = await set(1000, "image/png");
    expect(await fileExists(t, first.file)).toBe(false);
    expect(await fileExists(t, second.file)).toBe(true);

    const notImage = await set(1000, "application/pdf");
    expect(notImage.result).toEqual({ error: "unsupported_file_type" });
    expect(await fileExists(t, notImage.file)).toBe(false);
    const big = await set(5 * 1024 * 1024 + 1, "image/png");
    expect(big.result).toEqual({ error: "file_too_large" });
    expect(await fileExists(t, big.file)).toBe(false);
    expect((await a.as.query(api.userSettings.mine, {}))!.profile_picture_url).toBe((second.result as { url: string }).url);
  });

  test("an attachment intent can't set a profile picture", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t);
    const b = await addUser(t);
    await addSettings(t, a.id);
    const thread = await addDirectThread(t, a.id, b.id);
    const { intent_id } = await a.as.mutation(api.attachments.generateUploadUrl, { expected_user_id: a.id, thread_id: thread });
    const file = await store(t, 1000, "image/png");
    expect(await errorCode(a.as.mutation(api.userSettings.setProfilePicture, { expected_user_id: a.id, intent_id, storage_id: file }))).toBe(
      "invalid_intent",
    );
  });
});
