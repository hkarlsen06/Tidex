import { afterEach, beforeEach, expect, test } from "bun:test";
import { createECDH } from "node:crypto";
import { convexTest } from "convex-test";
import { api, internal } from "../convex/_generated/api";
import { b64url } from "../convex/lib/webPush";
import schema from "../convex/schema";

// A banned user gets nothing. lib/auth.ts turns them away from every function they call.
// These cover what Tidex sends or serves without a signed-in call.

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

type T = ReturnType<typeof convexTest>;
const uuid = () => crypto.randomUUID();
const now = () => new Date().toISOString();

async function addUser(t: T) {
  const id = uuid();
  const clerk = `user_${id}`;
  await t.run(async (ctx) => {
    await ctx.db.insert("users", { id, clerk_user_id: clerk, created_at: now(), revision: 1 });
    await ctx.db.insert("profiles", { id, schedule_time_zone: "Europe/Oslo", created_at: now(), updated_at: now(), revision: 1 });
  });
  return { id, as: t.withIdentity({ subject: clerk, sid: `sess_${id}` }) };
}

async function setBanned(t: T, userId: string, banned: boolean) {
  await t.run(async (ctx) => {
    const user = await ctx.db.query("users").withIndex("by_uuid", (q) => q.eq("id", userId)).unique();
    await ctx.db.patch(user!._id, { banned_at: banned ? now() : undefined });
  });
}

function browserKeys() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/${uuid()}`,
    p256dh: b64url(ecdh.getPublicKey()),
    auth: b64url(crypto.getRandomValues(new Uint8Array(16))),
  };
}

/** Runs `fn` with scheduled functions recorded instead of started. */
async function holdingScheduled<R>(fn: () => Promise<R>) {
  const real = globalThis.setTimeout;
  globalThis.setTimeout = ((() => 0) as unknown) as typeof setTimeout;
  try {
    return await fn();
  } finally {
    globalThis.setTimeout = real;
  }
}

function osloWallClock(at: number) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Oslo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date(at)).map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/** Every request to a push service: the browser endpoint or the APNs device token it went to. */
let pushed: string[] = [];
const realFetch = globalThis.fetch;
const savedEnv = { ...process.env };

beforeEach(async () => {
  pushed = [];
  globalThis.fetch = (async (url: string) => {
    pushed.push(url.startsWith("https://fcm.googleapis.com/") ? url : url.split("/").at(-1)!);
    return new Response(null, { status: 201 });
  }) as unknown as typeof fetch;
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"])) as CryptoKeyPair;
  process.env.VAPID_PUBLIC_KEY = b64url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)));
  process.env.VAPID_PRIVATE_KEY = (await crypto.subtle.exportKey("jwk", pair.privateKey)).d!;
  process.env.VAPID_SUBJECT = "https://tidex.no";
  delete process.env.APNS_KEY_ID;
  delete process.env.APNS_TEAM_ID;
  delete process.env.APNS_PRIVATE_KEY;
  process.env.APNS_RECIPIENTS = "all";
});

afterEach(() => {
  globalThis.fetch = realFetch;
  process.env = { ...savedEnv };
});

test("a friend's message is not pushed to a banned user", async () => {
  const t = convexTest(schema, modules);
  const friend = await addUser(t);
  const user = await addUser(t);
  const keys = browserKeys();
  await user.as.mutation(api.webPush.subscribe, { ...keys, expected_user_id: user.id });
  const thread_id = await holdingScheduled(async () => {
    await t.mutation(internal.sharing.startShare, { owner_id: friend.id, target_id: user.id, show_earnings: false });
    return (await friend.as.mutation(api.threads.getOrCreateDirect, { other_user_id: user.id }))!.thread_id;
  });
  const message = (body: string) =>
    holdingScheduled(() => friend.as.mutation(api.messages.send, { thread_id, client_id: uuid(), body }));
  const statuses = async () =>
    (await t.run((ctx) => ctx.db.query("notifications_outbox").collect()))
      .filter((n) => n.notification_type === "thread_message")
      .map((n) => n.status);

  await message("Before the ban");
  await t.action(internal.push.run, {});
  expect(await statuses()).toEqual(["sent"]);
  expect(pushed.every((url) => url === keys.endpoint)).toBe(true);
  const before = pushed.length;
  expect(before).toBeGreaterThan(0);

  await setBanned(t, user.id, true);
  await message("After the ban");
  await t.action(internal.push.run, {});
  expect(pushed.length).toBe(before);
  expect(await statuses()).toEqual(["sent", "skipped"]);
});

test("a banned user's saved calendar URL stops working until the ban is lifted", async () => {
  const t = convexTest(schema, modules);
  const user = await addUser(t);
  const { raw_token } = await user.as.mutation(api.calendarSubscriptions.create, {});
  const feed = async () => (await t.fetch(`/calendar-feed/${raw_token}.ics`)).status;
  expect(await feed()).toBe(200);

  await setBanned(t, user.id, true);
  expect(await feed()).toBe(404);

  await setBanned(t, user.id, false);
  expect(await feed()).toBe(200);
});

test("a banned user gets no shift reminder in the browser", async () => {
  const t = convexTest(schema, modules);
  const user = await addUser(t);
  await user.as.mutation(api.webPush.subscribe, { ...browserKeys(), expected_user_id: user.id });
  await user.as.mutation(api.notificationPreferences.upsert, { expected_user_id: user.id, shift_reminder_minutes_array: [10] });
  const job = uuid();
  await user.as.mutation(api.jobs.insert, { row: { id: job, name: "Café" }, expected_user_id: user.id, payroll_revision: "2026-11" });
  // Starts 13 to 14 minutes from now, so the 10-minute reminder is due in 3 to 4 minutes.
  const wall = osloWallClock(Math.ceil((Date.now() + 13 * 60_000) / 60_000) * 60_000);
  await user.as.mutation(api.userShifts.insert, {
    row: { id: uuid(), job_id: job, shift_date: wall.date, start_time: wall.time, end_time: "23:59" },
    expected_user_id: user.id,
    payroll_revision: "2026-11",
  });
  const window = { user_id: user.id, from: Date.now() - 5 * 60_000, to: Date.now() + 5 * 60_000 };
  expect(await holdingScheduled(() => t.mutation(internal.webReminders.claim, window))).toBe(1);
  const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
  const send = scheduled.find((s) => s.name.includes("webReminders") && s.name.includes("send"))!;

  await setBanned(t, user.id, true);
  expect(await t.action(internal.webReminders.send, send.args[0] as never)).toEqual({ skipped: true });
  expect(pushed).toEqual([]);
  // The next pass plans nothing for them either.
  expect(await t.run((ctx) => ctx.db.query("web_reminder_deliveries").collect())).toEqual([]);
  expect(await holdingScheduled(() => t.mutation(internal.webReminders.claim, window))).toBe(0);
});
