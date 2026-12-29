import { expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { api } from "../convex/_generated/api";
import { buildStats, FIELDS, type Item, type StatsRows } from "../convex/lib/adminStats";
import schema from "../convex/schema";
import { errorCode, modules } from "./convex-test-helpers";

type T = ReturnType<typeof convexTest>;
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const uuid = () => crypto.randomUUID();

async function addUser(t: T, opts: { createdDaysAgo: number; openedDaysAgo?: number; role?: "admin"; email?: string; build?: string }) {
  const id = uuid();
  await t.run(async (ctx) => {
    await ctx.db.insert("users", { id, clerk_user_id: `user_${id}`, created_at: daysAgo(opts.createdDaysAgo), revision: 1, role: opts.role, email: opts.email });
    if (opts.openedDaysAgo === undefined) return;
    await ctx.db.insert("user_app_activity", {
      user_id: id, first_active_at: daysAgo(opts.createdDaysAgo), last_active_at: daysAgo(opts.openedDaysAgo), open_count: 9, active_days: 6, app_version: "3.5.2", build_number: opts.build,
    });
  });
  return { id, as: t.withIdentity({ subject: `user_${id}` }) };
}

async function addShifts(t: T, user_id: string, createdDaysAgo: number, count: number) {
  await t.run(async (ctx) => {
    for (let i = 0; i < count; i++) {
      await ctx.db.insert("user_shifts", {
        id: uuid(), user_id, job_id: "job", shift_date: "2026-01-05", start_time: "22:00", end_time: "06:00",
        created_at: daysAgo(createdDaysAgo), updated_at: daysAgo(createdDaysAgo), revision: 1,
      });
    }
  });
}

test("only an admin reads the stats or the people behind them", async () => {
  const t = convexTest(schema, modules);
  const user = await addUser(t, { createdDaysAgo: 1 });
  expect(await errorCode(user.as.action(api.adminStats.overview, { days: 30 }))).toBe("forbidden");
  expect(await errorCode(user.as.action(api.adminStats.detail, { days: 30, key: "active" }))).toBe("forbidden");
  expect(await errorCode(t.action(api.adminStats.overview, { days: 30 }))).toBe("not_authorized");
});

test("a number counts its period, leaves out the admin, and opens exactly the people it counted", async () => {
  const t = convexTest(schema, modules);
  const admin = await addUser(t, { createdDaysAgo: 3, openedDaysAgo: 0, role: "admin" });
  const recent = await addUser(t, { createdDaysAgo: 5, openedDaysAgo: 2 });
  const quiet = await addUser(t, { createdDaysAgo: 45, openedDaysAgo: 20 });
  await addShifts(t, admin.id, 1, 5);
  await addShifts(t, recent.id, 2, 3);
  await addShifts(t, quiet.id, 40, 2);

  const page = await admin.as.action(api.adminStats.overview, { days: 30 });
  const items = page.sections.flatMap((s): Item[] => s.items);
  const metric = (key: string) => items.flatMap((i) => (i.kind === "metrics" ? i.metrics : [])).find((m) => m.key === key)!;
  expect(metric("active").value).toBe("2");
  expect(metric("new").value).toBe("1");
  expect(metric("shifts")).toMatchObject({ value: "3", change: { text: "from 2", direction: "up" } });

  const detail = (key: string, days: 7 | 30 = 30) => admin.as.action(api.adminStats.detail, { days, key });
  const ids = (d: Awaited<ReturnType<typeof detail>>) => d.people.map((g) => g.people.map((p) => p.user.id));
  expect(ids(await detail("active", 7))).toEqual([[recent.id]]);
  expect(ids(await detail("shifts"))).toEqual([[recent.id]]);
  expect(ids(await detail("quiet"))).toEqual([[quiet.id]]);
  expect(ids(await detail("answer-version-3.5.2"))).toEqual([[recent.id, quiet.id]]);

  expect(await errorCode(detail("nope"))).toBe("not_found");
});

test("test accounts, accounts an admin leaves out and development builds are not counted", async () => {
  const t = convexTest(schema, modules);
  const admin = await addUser(t, { createdDaysAgo: 3, openedDaysAgo: 0, role: "admin" });
  const real = await addUser(t, { createdDaysAgo: 5, openedDaysAgo: 2, email: "kari@example.com", build: "100" });
  const joke = await addUser(t, { createdDaysAgo: 5, openedDaysAgo: 2, email: "ola@example.com", build: "100" });
  const tester = await addUser(t, { createdDaysAgo: 6, openedDaysAgo: 2, email: "kari+test@example.com", build: "999" });
  for (const user of [real, joke, tester]) await addShifts(t, user.id, 2, 3);
  await t.run(async (ctx) => {
    for (const build_number of ["100", "999"]) {
      await ctx.db.insert("auth_diagnostic_events", {
        id: uuid(), occurred_at: daysAgo(1), created_at: daysAgo(1), event_type: "session_fetch_failed", severity: "error",
        build_number, metadata: { install_id: `phone-${build_number}` },
      });
    }
  });
  const detail = (key: string) => admin.as.action(api.adminStats.detail, { days: 30, key });
  const ids = async (key: string) => (await detail(key)).people.flatMap((g) => g.people.map((p) => p.user.id)).sort();

  expect(await ids("shifts")).toEqual([real.id, joke.id].sort());
  expect((await detail("sign-in")).value).toBe("1");

  await admin.as.mutation(api.admin.setLeftOutOfStats, { target_user_id: joke.id, left_out: true });
  expect(await ids("shifts")).toEqual([real.id]);
  expect((await detail("shifts")).value).toBe("3");
  expect(await ids("left-out")).toEqual([admin.id, joke.id, tester.id].sort());

  // An admin's choice wins over the address.
  await admin.as.mutation(api.admin.setLeftOutOfStats, { target_user_id: tester.id, left_out: false });
  expect(await ids("shifts")).toEqual([real.id, tester.id].sort());
  expect(await errorCode(real.as.mutation(api.admin.setLeftOutOfStats, { target_user_id: joke.id, left_out: false }))).toBe("forbidden");
});

test("every number on the page opens something", () => {
  const rows = Object.fromEntries(Object.keys(FIELDS).map((table) => [table, []])) as unknown as StatsRows;
  const user = { id: "u", created_at: daysAgo(60), providers: ["apple"] };
  const activity = { user_id: "u", first_active_at: daysAgo(60), last_active_at: daysAgo(1), active_days: 6 };
  const { overview, details } = buildStats(
    { ...rows, users: [user], user_app_activity: [activity] },
    { signIn: [], failedPushes: [], deletions: [daysAgo(1)] },
    { adminId: "admin", days: 30, timeZone: "Europe/Oslo", now: Date.now() },
  );
  const keys = overview.sections.flatMap((s) => s.items).flatMap((i) => {
    if (i.kind === "metrics") return i.metrics.map((m) => m.key);
    if (i.kind === "alerts") return i.alerts.map((a) => a.key);
    if (i.kind === "answers") return i.answers.map((a) => a.key);
    return (i.kind === "bars" ? i.bars : i.columns).flatMap((b) => b.key ?? []);
  });
  expect(keys.length).toBeGreaterThan(40);
  expect(keys.filter((key) => !details.has(key))).toEqual([]);
});
