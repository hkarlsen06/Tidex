import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import { createECDH, createHmac } from "node:crypto";
import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import ece from "http_ece";
import { api, internal } from "../convex/_generated/api";
import { queueThreadMessage } from "../convex/lib/notify";
import { b64url } from "../convex/lib/webPush";
import schema from "../convex/schema";
import { recordWebPushResults as recordResults } from "../convex/webPush";

// Web Push end to end inside convex-test: subscriptions, the outbox sender and the
// reminder cron, with the push service replaced by a fetch that records each request and
// a browser key pair that decrypts what it got.

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

type T = ReturnType<typeof convexTest>;
const now = () => new Date().toISOString();

async function addUser(t: T, opts: { role?: "admin"; locale?: string; timeZone?: string } = {}) {
  const id = crypto.randomUUID();
  const clerk = `user_${id}`;
  await t.run(async (ctx) => {
    await ctx.db.insert("users", { id, clerk_user_id: clerk, created_at: now(), revision: 1, role: opts.role, locale: opts.locale });
    if (opts.timeZone !== undefined) {
      await ctx.db.insert("profiles", { id, schedule_time_zone: opts.timeZone, created_at: now(), updated_at: now(), revision: 1 });
    }
  });
  return { id, as: t.withIdentity({ subject: clerk, sid: `sess_${id}` }) };
}

function browser(endpoint = `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`) {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = b64url(crypto.getRandomValues(new Uint8Array(16)));
  return {
    keys: { endpoint, p256dh: b64url(ecdh.getPublicKey()), auth },
    read: (body: Uint8Array) =>
      JSON.parse(new TextDecoder().decode(ece.decrypt(Buffer.from(body), { version: "aes128gcm", privateKey: ecdh, authSecret: auth }))),
  };
}

type Sent = { url: string; headers: Record<string, string>; body: Uint8Array };
let sent: Sent[] = [];
let status = 201;
let statusByUrl: Record<string, number> = {};
const realFetch = globalThis.fetch;
const savedEnv = { ...process.env };

beforeEach(async () => {
  sent = [];
  status = 201;
  statusByUrl = {};
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    sent.push({ url, headers: init.headers as Record<string, string>, body: new Uint8Array(init.body as Uint8Array) });
    return new Response(null, { status: statusByUrl[url] ?? status });
  }) as typeof fetch;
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

async function code(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ConvexError) return (error.data as { code: string }).code;
    throw error;
  }
  return "ok";
}

/** Runs `fn` with scheduled functions recorded instead of started, and returns them. */
async function holdingScheduled<R>(t: T, fn: () => Promise<R>) {
  const real = globalThis.setTimeout;
  globalThis.setTimeout = ((() => 0) as unknown) as typeof setTimeout;
  try {
    return await fn();
  } finally {
    globalThis.setTimeout = real;
  }
}

async function queuePush(t: T, recipient: string, row: { notification_type: string; data_payload: object; title?: string; body?: string }) {
  const id = crypto.randomUUID();
  await t.run(async (ctx) => {
    await ctx.db.insert("notifications_outbox", {
      id,
      recipient_id: recipient,
      title: row.title ?? "Tidex replied to your feedback",
      body: row.body ?? "Thanks!",
      notification_type: row.notification_type,
      data_payload: row.data_payload,
      idempotency_key: id,
      status: "pending",
      due_at: now(),
      attempts: 0,
      created_at: now(),
      updated_at: now(),
    });
  });
  return id;
}

const outbox = (t: T, id: string) => t.run((ctx) => ctx.db.query("notifications_outbox").withIndex("by_uuid", (q) => q.eq("id", id)).unique());
const subscriptionRows = (t: T) => t.run((ctx) => ctx.db.query("web_push_subscriptions").collect());

describe("subscriptions", () => {
  test("only push service endpoints and real keys are saved, and an endpoint follows its last user", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t);
    const b = await addUser(t);
    const keys = browser().keys;
    expect(await code(a.as.mutation(api.webPush.subscribe, { ...keys, endpoint: "https://evil.example/x", expected_user_id: a.id }))).toBe("invalid_endpoint");
    expect(await code(a.as.mutation(api.webPush.subscribe, { ...keys, auth: "AAAA", expected_user_id: a.id }))).toBe("invalid_keys");
    expect(await code(a.as.mutation(api.webPush.subscribe, { ...keys, expected_user_id: b.id }))).toBe("wrong_user");

    await a.as.mutation(api.webPush.subscribe, { ...keys, user_agent: "Chrome", expected_user_id: a.id });
    await a.as.mutation(api.webPush.subscribe, { ...keys, expected_user_id: a.id });
    expect((await a.as.query(api.webPush.mine, {})).map((s) => [s.endpoint, s.user_agent])).toEqual([[keys.endpoint, "Chrome"]]);

    await b.as.mutation(api.webPush.subscribe, { ...keys, expected_user_id: b.id });
    expect(await a.as.query(api.webPush.mine, {})).toEqual([]);
    expect((await b.as.query(api.webPush.mine, {})).length).toBe(1);

    await a.as.mutation(api.webPush.unsubscribe, { endpoint: keys.endpoint });
    expect((await b.as.query(api.webPush.mine, {})).length).toBe(1);
    await b.as.mutation(api.webPush.unsubscribe, { endpoint: keys.endpoint });
    expect(await subscriptionRows(t)).toEqual([]);
  });

  test("an endpoint moves to another user only with its stored keys, and a late result for old keys is dropped", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t);
    const b = await addUser(t);
    const keys = browser().keys;
    await a.as.mutation(api.webPush.subscribe, { ...keys, expected_user_id: a.id });

    const stolen = { ...browser().keys, endpoint: keys.endpoint };
    expect(await code(b.as.mutation(api.webPush.subscribe, { ...stolen, expected_user_id: b.id }))).toBe("endpoint_in_use");
    expect(await code(b.as.mutation(api.webPush.subscribe, { ...keys, auth: stolen.auth, expected_user_id: b.id }))).toBe("endpoint_in_use");
    expect((await a.as.query(api.webPush.mine, {})).length).toBe(1);
    expect(await b.as.query(api.webPush.mine, {})).toEqual([]);

    // The owner can renew the same endpoint with new keys; a send to the old keys that fails late must not touch it.
    const [row] = await subscriptionRows(t);
    await a.as.mutation(api.webPush.subscribe, { ...stolen, expected_user_id: a.id });
    await t.run((ctx) =>
      recordResults(ctx, [{ id: row!._id, outcome: "gone", auth: keys.auth }]),
    );
    expect((await subscriptionRows(t)).length).toBe(1);
    await t.run((ctx) => recordResults(ctx, [{ id: row!._id, outcome: "gone", auth: stolen.auth }]));
    expect(await subscriptionRows(t)).toEqual([]);
  });

  test("the public key is null until all three VAPID variables are set", async () => {
    const t = convexTest(schema, modules);
    expect(await t.query(api.webPush.publicKey, {})).toBe(process.env.VAPID_PUBLIC_KEY!);
    delete process.env.VAPID_SUBJECT;
    expect(await t.query(api.webPush.publicKey, {})).toBeNull();
  });

  test("account deletion removes the user's subscriptions and reminder records", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t);
    await a.as.mutation(api.webPush.subscribe, { ...browser().keys, expected_user_id: a.id });
    await t.run(async (ctx) => {
      await ctx.db.insert("web_reminder_deliveries", {
        user_id: a.id, kind: "shift", item_id: "s", date: "2026-12-10", offset_minutes: 60, fire_at: now(), created_at: now(),
      });
    });
    while (!(await t.mutation(internal.account.step, { user_id: a.id, first: false })));
    expect(await subscriptionRows(t)).toEqual([]);
    expect(await t.run((ctx) => ctx.db.query("web_reminder_deliveries").collect())).toEqual([]);
  });

  test("a Clerk session that ended takes the browsers it subscribed, and only a signed, fresh webhook counts", async () => {
    const secret = `whsec_${Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString("base64")}`;
    process.env.CLERK_WEBHOOK_SECRET = secret;
    const clerkEvent = (type: string, sessionId: string, { key = secret, at = Date.now() } = {}) => {
      const body = JSON.stringify({ object: "event", type, data: { object: "session", id: sessionId } });
      const id = `msg_${crypto.randomUUID()}`;
      const timestamp = String(Math.floor(at / 1000));
      const signature = createHmac("sha256", Buffer.from(key.slice("whsec_".length), "base64")).update(`${id}.${timestamp}.${body}`).digest("base64");
      return { method: "POST", headers: { "svix-id": id, "svix-timestamp": timestamp, "svix-signature": `v1,${signature}` }, body };
    };
    const t = convexTest(schema, modules);
    const a = await addUser(t);
    const library = browser().keys;
    const home = browser().keys;
    await a.as.mutation(api.webPush.subscribe, { ...library, expected_user_id: a.id });
    const homeSession = t.withIdentity({ subject: `user_${a.id}`, sid: "sess_home_old" });
    await homeSession.mutation(api.webPush.subscribe, { ...home, expected_user_id: a.id });
    // Signed in again at home: the browser's subscription now belongs to the new session.
    await t.withIdentity({ subject: `user_${a.id}`, sid: "sess_home" }).mutation(api.webPush.subscribe, { ...home, expected_user_id: a.id });

    const forged = `whsec_${Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString("base64")}`;
    expect((await t.fetch("/clerk-webhook", clerkEvent("session.revoked", `sess_${a.id}`, { key: forged }))).status).toBe(401);
    expect((await t.fetch("/clerk-webhook", clerkEvent("session.revoked", `sess_${a.id}`, { at: Date.now() - 10 * 60_000 }))).status).toBe(401);
    expect((await t.fetch("/clerk-webhook", clerkEvent("session.revoked", "sess_home_old"))).status).toBe(204);
    expect((await subscriptionRows(t)).length).toBe(2);

    // Log out everywhere on the phone revokes the library computer's session.
    expect((await t.fetch("/clerk-webhook", clerkEvent("session.revoked", `sess_${a.id}`))).status).toBe(204);
    expect((await a.as.query(api.webPush.mine, {})).map((s) => s.endpoint)).toEqual([home.endpoint]);

    // The library tab's token still passes for up to a minute, and its repair saves the row it saw go.
    expect(await code(a.as.mutation(api.webPush.subscribe, { ...library, expected_user_id: a.id }))).toBe("session_ended");
    expect((await subscriptionRows(t)).map((s) => s.endpoint)).toEqual([home.endpoint]);
    // A session that ended with no browser subscribed can't add one either.
    const fresh = t.withIdentity({ subject: `user_${a.id}`, sid: "sess_unused" });
    expect((await t.fetch("/clerk-webhook", clerkEvent("session.ended", "sess_unused"))).status).toBe(204);
    expect(await code(fresh.mutation(api.webPush.subscribe, { ...browser().keys, expected_user_id: a.id }))).toBe("session_ended");
    expect((await subscriptionRows(t)).length).toBe(1);
  });

  test("admin broadcasts count users who only have a browser subscription", async () => {
    const t = convexTest(schema, modules);
    const admin = await addUser(t, { role: "admin" });
    const webOnly = await addUser(t);
    expect(await admin.as.query(api.admin.previewTarget, { target: "all" })).toEqual({ count: 0 });
    await webOnly.as.mutation(api.webPush.subscribe, { ...browser().keys, expected_user_id: webOnly.id });
    expect(await admin.as.query(api.admin.previewTarget, { target: "all" })).toEqual({ count: 1 });
  });
});

describe("outbox to browsers", () => {
  test("a queued push reaches the browser encrypted, with the route iOS would open", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t);
    const b = browser();
    await a.as.mutation(api.webPush.subscribe, { ...b.keys, expected_user_id: a.id });
    const id = await queuePush(t, a.id, { notification_type: "feedback_responded", data_payload: { type: "feedback_responded", feedback_id: "f1" } });

    expect(await t.action(internal.push.run, {})).toEqual({ claimed: 1, jobs: 1 });
    expect(sent.length).toBe(1);
    expect(sent[0]!.url).toBe(b.keys.endpoint);
    expect(sent[0]!.headers).toMatchObject({ "Content-Encoding": "aes128gcm", TTL: String(28 * 86_400), Urgency: "normal" });
    expect(sent[0]!.headers.Authorization).toMatch(/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/);
    expect(b.read(sent[0]!.body)).toEqual({
      title: "Tidex replied to your feedback",
      body: "Thanks!",
      tag: `feedback_responded:${id}`,
      url: "/settings/feedback",
      type: "feedback_responded",
      badge: 0,
    });
    expect((await outbox(t, id))!.status).toBe("sent");
    expect((await subscriptionRows(t))[0]!.last_success_at).toBeDefined();
  });

  test("a chat push tells the open app its type and message, and the icon its unread count", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t);
    const friend = await addUser(t);
    const b = browser();
    await a.as.mutation(api.webPush.subscribe, { ...b.keys, expected_user_id: a.id });
    const thread = crypto.randomUUID();
    const messageId = crypto.randomUUID();
    await t.run(async (ctx) => {
      const at = now();
      await ctx.db.insert("threads", { id: thread, kind: "direct", metadata: {}, last_message_at: at, created_at: at, revision: 1 });
      await ctx.db.insert("direct_threads", { thread_id: thread, user_low_id: a.id, user_high_id: friend.id, created_at: at });
      await ctx.db.insert("thread_memberships", { thread_id: thread, user_id: a.id, role: "member", status: "active", joined_at: at, revision: 1 });
      await ctx.db.insert("thread_user_state", { thread_id: thread, user_id: a.id, muted: false, unread_count: 3, updated_at: at, revision: 1 });
    });
    await queuePush(t, a.id, {
      notification_type: "thread_message",
      title: "Bea",
      body: "Hi",
      data_payload: { type: "thread_message", thread_id: thread, message_id: messageId },
    });
    await t.action(internal.push.run, {});
    expect(b.read(sent[0]!.body)).toMatchObject({ type: "thread_message", message_id: messageId, badge: 3, url: `/friends/chat/${thread}` });
  });

  test("a shared-shift push names every shift of its batch, so the open app can tell two shifts on one day apart", async () => {
    try {
      setSystemTime(new Date("2026-12-04T10:00:00Z"));
      const t = convexTest(schema, modules);
      const viewer = await addUser(t);
      const owner = await addUser(t);
      const b = browser();
      await viewer.as.mutation(api.webPush.subscribe, { ...b.keys, expected_user_id: viewer.id });
      await t.run((ctx) =>
        ctx.db.insert("shift_shares", {
          id: crypto.randomUUID(), owner_id: owner.id, viewer_id: viewer.id, show_earnings: false, blocked: false,
          muted: false, owner_muted: false, hidden: false, created_at: now(), revision: 1,
        }),
      );
      const job = crypto.randomUUID();
      const base = { expected_user_id: owner.id, payroll_revision: "2026-11" };
      await owner.as.mutation(api.jobs.insert, { ...base, row: { id: job, name: "Café" } });
      const shifts = [crypto.randomUUID(), crypto.randomUUID()];
      await holdingScheduled(t, async () => {
        for (const [i, id] of shifts.entries()) {
          await owner.as.mutation(api.userShifts.insert, { ...base, row: { id, job_id: job, shift_date: "2026-12-05", start_time: `0${8 + i}:00`, end_time: "17:00" } });
        }
      });

      setSystemTime(new Date("2026-12-04T10:02:00Z"));
      await t.action(internal.push.run, {});
      const message = b.read(sent[0]!.body);
      expect(message).toMatchObject({ type: "shared_shift_added", url: `/friends/${owner.id}?dates=2026-12-05` });
      expect([...message.shift_ids].sort()).toEqual([...shifts].sort());
    } finally {
      setSystemTime();
    }
  });

  test("a gone subscription is deleted and the push fails like a dead device", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t);
    await a.as.mutation(api.webPush.subscribe, { ...browser().keys, expected_user_id: a.id });
    const id = await queuePush(t, a.id, { notification_type: "feedback_responded", data_payload: { type: "feedback_responded" } });
    status = 410;
    await t.action(internal.push.run, {});
    expect(await outbox(t, id)).toMatchObject({ status: "failed", error_message: "All devices failed" });
    expect(await subscriptionRows(t)).toEqual([]);
  });

  test("an incoming message cannot inherit a partial retry's device list", async () => {
    const t = convexTest(schema, modules);
    const recipient = await addUser(t);
    const sender = await addUser(t);
    const thread = crypto.randomUUID();
    const id = await queuePush(t, recipient.id, { notification_type: "thread_message", data_payload: { thread_id: thread } });
    const previous = (await outbox(t, id))!;
    await holdingScheduled(t, () => t.run(async (ctx) => {
      await ctx.db.patch(previous._id, { thread_id: thread, attempts: 1, retry_destinations: ["web:retry"] });
      await ctx.db.insert("thread_memberships", {
        thread_id: thread, user_id: recipient.id, role: "member", status: "active", joined_at: now(), revision: 1,
      });
      await queueThreadMessage(ctx, {
        id: crypto.randomUUID(), thread_id: thread, sender_user_id: sender.id, created_at: now(), body: "New message",
      } as Parameters<typeof queueThreadMessage>[1], "direct");
    }));
    const rows = await t.run((ctx) => ctx.db.query("notifications_outbox").collect());
    expect(rows).toHaveLength(2);
    expect(rows.find((n) => n.id === id)!.retry_destinations).toEqual(["web:retry"]);
    const fresh = rows.find((n) => n.id !== id)!;
    expect(fresh.retry_destinations).toBeUndefined();
    expect(fresh.attempts).toBe(0);
    expect(fresh.body).toBe("New message");
  });

  test("a provider outage does not unregister the browser at the failure threshold", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t);
    await a.as.mutation(api.webPush.subscribe, { ...browser().keys, expected_user_id: a.id });
    const [row] = await subscriptionRows(t);
    await t.run(async (ctx) => {
      await ctx.db.patch(row!._id, { failure_count: 49 });
      await recordResults(ctx, [{ id: row!._id, outcome: "retryable" }]);
    });
    expect((await subscriptionRows(t))[0]!.failure_count).toBe(50);
  });

  test("a partial delivery retries only the unavailable destination", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t);
    const good = browser();
    const flaky = browser();
    await a.as.mutation(api.webPush.subscribe, { ...good.keys, expected_user_id: a.id });
    await a.as.mutation(api.webPush.subscribe, { ...flaky.keys, expected_user_id: a.id });
    const id = await queuePush(t, a.id, { notification_type: "feedback_responded", data_payload: { type: "feedback_responded" } });
    statusByUrl[flaky.keys.endpoint] = 503;
    await t.action(internal.push.run, {});
    expect(sent.map((s) => s.url).sort()).toEqual([good.keys.endpoint, flaky.keys.endpoint].sort());
    const pending = (await outbox(t, id))!;
    expect(pending).toMatchObject({ status: "pending", attempts: 1 });
    expect(pending.retry_destinations).toHaveLength(1);
    await t.run((ctx) => ctx.db.patch(pending._id, { due_at: new Date(0).toISOString() }));
    sent = [];
    statusByUrl = {};
    await t.action(internal.push.run, {});
    expect(sent.map((s) => s.url)).toEqual([flaky.keys.endpoint]);
    expect((await outbox(t, id))!.status).toBe("sent");
  });

  test("a push service outage leaves the push pending for a retry", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t);
    await a.as.mutation(api.webPush.subscribe, { ...browser().keys, expected_user_id: a.id });
    const id = await queuePush(t, a.id, { notification_type: "feedback_responded", data_payload: { type: "feedback_responded" } });
    status = 503;
    await t.action(internal.push.run, {});
    expect(await outbox(t, id)).toMatchObject({ status: "pending", attempts: 1 });
    // Draining the next batch must not consume another attempt during the same outage.
    expect(await t.action(internal.push.run, {})).toEqual({ processed: 0 });
    expect((await subscriptionRows(t))[0]!.failure_count).toBe(1);
  });

  test("without VAPID or APNs keys nothing is claimed, and APNS_RECIPIENTS gates browsers too", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t);
    await a.as.mutation(api.webPush.subscribe, { ...browser().keys, expected_user_id: a.id });
    const id = await queuePush(t, a.id, { notification_type: "share_started", data_payload: {} });

    delete process.env.APNS_RECIPIENTS;
    expect(await t.action(internal.push.run, {})).toEqual({ skipped: "APNS_RECIPIENTS is not set" });
    process.env.APNS_RECIPIENTS = crypto.randomUUID();
    await t.action(internal.push.run, {});
    expect(await outbox(t, id)).toMatchObject({ status: "skipped", error_message: "Recipient is not in APNS_RECIPIENTS" });

    const other = await queuePush(t, a.id, { notification_type: "share_started", data_payload: {} });
    process.env.APNS_RECIPIENTS = "all";
    delete process.env.VAPID_PRIVATE_KEY;
    expect(await t.action(internal.push.run, {})).toEqual({ skipped: "APNs is not configured" });
    expect((await outbox(t, other))!.status).toBe("pending");
    expect(sent).toEqual([]);
  });
});

/** The local date and time in Oslo, as stored in user_shifts. */
function osloWallClock(at: number) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Oslo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date(at)).map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

describe("reminders to browsers", () => {
  test("a shift reminder is claimed once, sent at its time, and never touches the outbox", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t, { locale: "nb-NO", timeZone: "Europe/Oslo" });
    const b = browser();
    await a.as.mutation(api.webPush.subscribe, { ...b.keys, expected_user_id: a.id });
    await a.as.mutation(api.notificationPreferences.upsert, { expected_user_id: a.id, shift_reminder_minutes_array: [10] });
    const job = crypto.randomUUID();
    await a.as.mutation(api.jobs.insert, { row: { id: job, name: "Café" }, expected_user_id: a.id, payroll_revision: "2026-11" });
    // Starts 13 to 14 minutes from now, so the 10-minute reminder is due in 3 to 4 minutes.
    const start = Math.ceil((Date.now() + 13 * 60_000) / 60_000) * 60_000;
    const wall = osloWallClock(start);
    const shiftId = crypto.randomUUID();
    await a.as.mutation(api.userShifts.insert, {
      row: { id: shiftId, job_id: job, shift_date: wall.date, start_time: wall.time, end_time: "23:59" },
      expected_user_id: a.id,
      payroll_revision: "2026-11",
    });

    const window = { user_id: a.id, from: Date.now() - 5 * 60_000, to: Date.now() + 5 * 60_000 };
    expect(await holdingScheduled(t, () => t.mutation(internal.webReminders.claim, window))).toBe(1);
    expect(await holdingScheduled(t, () => t.mutation(internal.webReminders.claim, window))).toBe(0);
    const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    const sends = scheduled.filter((s) => s.name.includes("webReminders") && s.name.includes("send"));
    expect(sends.length).toBe(1);
    expect(sends[0]!.scheduledTime).toBe(start - 10 * 60_000);
    const args = sends[0]!.args[0] as Record<string, unknown>;
    expect(args).toMatchObject({ user_id: a.id, kind: "shift", item_id: shiftId, offset_minutes: 10, attempt: 1 });

    expect(await t.action(internal.webReminders.send, args as never)).toEqual({ sent: 1 });
    expect(sent.length).toBe(1);
    expect(sent[0]!.headers).toMatchObject({ Urgency: "high" });
    expect(Number(sent[0]!.headers.TTL)).toBeLessThanOrEqual(15 * 60);
    expect(b.read(sent[0]!.body)).toEqual({
      title: "10 minutter til neste vakt",
      body: `${osloWallClock(start - 10 * 60_000).date === wall.date ? "I dag" : "I morgen"} kl. ${wall.time}-23:59`,
      tag: `shift-reminder:${shiftId}:10`,
      url: `/schedule?dates=${wall.date}&shiftIds=${shiftId}&action=highlight`,
      id: `shift:${shiftId}:${wall.date}:10:${start - 10 * 60_000}`,
    });
    // A second send of the same reminder does nothing.
    expect(await t.action(internal.webReminders.send, args as never)).toEqual({ skipped: true });
    expect(sent.length).toBe(1);
    expect(await t.run((ctx) => ctx.db.query("notifications_outbox").collect())).toEqual([]);
  });

  test("a reminder for a shift deleted before its time is dropped at send time", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t, { timeZone: "Europe/Oslo" });
    await a.as.mutation(api.webPush.subscribe, { ...browser().keys, expected_user_id: a.id });
    await a.as.mutation(api.notificationPreferences.upsert, { expected_user_id: a.id, shift_reminder_minutes_array: [10] });
    const job = crypto.randomUUID();
    await a.as.mutation(api.jobs.insert, { row: { id: job, name: "Café" }, expected_user_id: a.id, payroll_revision: "2026-11" });
    const wall = osloWallClock(Math.ceil((Date.now() + 13 * 60_000) / 60_000) * 60_000);
    const shiftId = crypto.randomUUID();
    const inserted = await a.as.mutation(api.userShifts.insert, {
      row: { id: shiftId, job_id: job, shift_date: wall.date, start_time: wall.time, end_time: "23:59" },
      expected_user_id: a.id,
      payroll_revision: "2026-11",
    });
    await holdingScheduled(t, () =>
      t.mutation(internal.webReminders.claim, { user_id: a.id, from: Date.now() - 5 * 60_000, to: Date.now() + 5 * 60_000 }),
    );
    const [send] = (await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())).filter((s) => s.name.includes("webReminders"));
    await holdingScheduled(t, () =>
      a.as.mutation(api.userShifts.remove, { id: shiftId, expected_revision: inserted.row.revision, expected_user_id: a.id, payroll_revision: "2026-11" }),
    );
    expect(await t.action(internal.webReminders.send, send!.args[0] as never)).toEqual({ skipped: true });
    expect(sent).toEqual([]);
  });

  test("users without a schedule time zone get no web reminders", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t);
    await a.as.mutation(api.webPush.subscribe, { ...browser().keys, expected_user_id: a.id });
    expect(
      await holdingScheduled(t, () => t.mutation(internal.webReminders.claim, { user_id: a.id, from: 0, to: Date.now() + 86_400_000 })),
    ).toBe(0);
  });

  async function dueReminder(t: T, a: Awaited<ReturnType<typeof addUser>>) {
    await a.as.mutation(api.notificationPreferences.upsert, { expected_user_id: a.id, shift_reminder_minutes_array: [10] });
    const job = crypto.randomUUID();
    await a.as.mutation(api.jobs.insert, { row: { id: job, name: "Café" }, expected_user_id: a.id, payroll_revision: "2026-11" });
    const wall = osloWallClock(Math.ceil((Date.now() + 13 * 60_000) / 60_000) * 60_000);
    await a.as.mutation(api.userShifts.insert, {
      row: { id: crypto.randomUUID(), job_id: job, shift_date: wall.date, start_time: wall.time, end_time: "23:59" },
      expected_user_id: a.id,
      payroll_revision: "2026-11",
    });
    await holdingScheduled(t, () =>
      t.mutation(internal.webReminders.claim, { user_id: a.id, from: Date.now() - 5 * 60_000, to: Date.now() + 5 * 60_000 }),
    );
    const [send] = (await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())).filter(
      (s) => s.name.includes("webReminders") && s.name.includes("send"),
    );
    return send!.args[0] as never;
  }
  const deliveryRow = (t: T) => t.run((ctx) => ctx.db.query("web_reminder_deliveries").first());

  test("a send that crashed after claiming the reminder is retried once its claim expires", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t, { timeZone: "Europe/Oslo" });
    const b = browser();
    await a.as.mutation(api.webPush.subscribe, { ...b.keys, expected_user_id: a.id });
    const args = await dueReminder(t, a);

    // `begin` ran and the action died before any request.
    const { attempt: _attempt, ...key } = args as unknown as { attempt: number };
    expect(await t.mutation(internal.webReminders.begin, key as never)).not.toBeNull();
    expect(await t.action(internal.webReminders.send, args)).toEqual({ skipped: true });
    expect(sent).toEqual([]);

    await t.run(async (ctx) => {
      const row = (await ctx.db.query("web_reminder_deliveries").first())!;
      await ctx.db.patch(row._id, { claimed_at: new Date(Date.now() - 2 * 60_000).toISOString() });
    });
    expect(await t.action(internal.webReminders.send, args)).toEqual({ sent: 1 });
    expect(sent.length).toBe(1);
    expect(await deliveryRow(t)).toMatchObject({ delivered_endpoints: [b.keys.endpoint] });
    expect((await deliveryRow(t))!.sent_at).toBeDefined();
  });

  test("a crashed send is retried by later ticks for as long as the reminder lives, and never after", async () => {
    const at = (time: string) => setSystemTime(new Date(`2026-12-10T${time}Z`));
    try {
      // 12:00 in Oslo. The shift starts at 12:14, so its 10-minute reminder fires at 12:04.
      at("11:00:00");
      const t = convexTest(schema, modules);
      const a = await addUser(t, { timeZone: "Europe/Oslo" });
      const b = browser();
      await a.as.mutation(api.webPush.subscribe, { ...b.keys, expected_user_id: a.id });
      await a.as.mutation(api.notificationPreferences.upsert, { expected_user_id: a.id, shift_reminder_minutes_array: [10] });
      const job = crypto.randomUUID();
      await a.as.mutation(api.jobs.insert, { row: { id: job, name: "Café" }, expected_user_id: a.id, payroll_revision: "2026-11" });
      await a.as.mutation(api.userShifts.insert, {
        row: { id: crypto.randomUUID(), job_id: job, shift_date: "2026-12-10", start_time: "12:14", end_time: "20:00" },
        expected_user_id: a.id,
        payroll_revision: "2026-11",
      });
      const sends = async () =>
        (await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())).filter(
          (s) => s.name.includes("webReminders") && s.name.includes("send"),
        );
      /** Runs the cron at `time` and returns the sends it scheduled. */
      const tick = async (time: string) => {
        at(time);
        const before = (await sends()).length;
        await holdingScheduled(t, () => t.action(internal.webReminders.tick, {}));
        return (await sends()).slice(before).map((s) => s.args[0] as { attempt: number });
      };
      const crash = async (args: { attempt: number }) => {
        const { attempt: _attempt, ...key } = args;
        expect(await t.mutation(internal.webReminders.begin, key as never)).not.toBeNull();
      };

      const [planned] = await tick("11:00:00");
      expect(planned).toMatchObject({ fire_at: "2026-12-10T11:04:00.000Z" });
      at("11:04:00");
      await crash(planned!);
      // The claim is still live and the reminder is only a minute late.
      expect(await tick("11:05:00")).toEqual([]);
      // The reminder has left the planning window, but its claim has expired. Dev sends only to APNS_RECIPIENTS.
      process.env.APNS_RECIPIENTS = crypto.randomUUID();
      expect(await tick("11:10:00")).toEqual([]);
      process.env.APNS_RECIPIENTS = "all";
      const [recovered] = await tick("11:10:00");
      expect(recovered).toMatchObject({ fire_at: "2026-12-10T11:04:00.000Z" });
      await crash(recovered!);

      // The last tick inside the reminder's 15 minutes still sends it, with a TTL that ends with it.
      const [last] = await tick("11:18:20");
      status = 503;
      expect(await holdingScheduled(t, () => t.action(internal.webReminders.send, last as never))).toEqual({ sent: 0 });
      expect(sent.length).toBe(1);
      expect(Number(sent[0]!.headers.TTL)).toBeLessThanOrEqual(40);
      // After its 15 minutes, no tick picks it up and the pending retry finds it stale.
      expect(await tick("11:20:00")).toEqual([]);
      const retry = (await sends()).find((s) => (s.args[0] as { attempt: number }).attempt === 2);
      expect(await t.action(internal.webReminders.send, retry!.args[0] as never)).toEqual({ skipped: true });
      expect(sent.length).toBe(1);
    } finally {
      setSystemTime();
    }
  });

  test("a browser that accepted the reminder before its send died is not sent it again", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t, { timeZone: "Europe/Oslo" });
    const done = browser();
    const stuck = browser();
    await a.as.mutation(api.webPush.subscribe, { ...done.keys, expected_user_id: a.id });
    await a.as.mutation(api.webPush.subscribe, { ...stuck.keys, expected_user_id: a.id });
    const args = await dueReminder(t, a);

    // The push service takes the reminder for one browser. The request to the other never
    // returns, so the action dies there, before `finish`.
    const respond = globalThis.fetch;
    let hang = true;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      if (url === stuck.keys.endpoint && hang) return await new Promise<Response>(() => {});
      return await respond(url, init);
    }) as typeof fetch;
    void t.action(internal.webReminders.send, args);
    for (let i = 0; i < 100 && (await deliveryRow(t))?.delivered_endpoints === undefined; i++) await Bun.sleep(10);

    // Its claim expires and `recover` sends it again.
    const first = sent.find((s) => s.url === done.keys.endpoint)!;
    hang = false;
    sent = [];
    await t.run(async (ctx) => {
      const row = (await ctx.db.query("web_reminder_deliveries").first())!;
      await ctx.db.patch(row._id, { claimed_at: new Date(Date.now() - 2 * 60_000).toISOString() });
    });
    expect(await t.action(internal.webReminders.send, args)).toEqual({ sent: 1 });
    expect(sent.map((s) => s.url)).toEqual([stuck.keys.endpoint]);
    expect((await deliveryRow(t))!.sent_at).toBeDefined();
    // Both sends carry one id, which the service worker shows once.
    expect(stuck.read(sent[0]!.body).id).toBe(done.read(first.body).id);
  });

  test("a browser that failed is retried alone, and one that accepted is not sent again", async () => {
    const t = convexTest(schema, modules);
    const a = await addUser(t, { timeZone: "Europe/Oslo" });
    const good = browser();
    const flaky = browser();
    await a.as.mutation(api.webPush.subscribe, { ...good.keys, expected_user_id: a.id });
    await a.as.mutation(api.webPush.subscribe, { ...flaky.keys, expected_user_id: a.id });
    const args = { ...(await dueReminder(t, a)) as object, attempt: 1 };

    statusByUrl[flaky.keys.endpoint] = 503;
    expect(await holdingScheduled(t, () => t.action(internal.webReminders.send, args as never))).toEqual({ sent: 1 });
    expect(sent.map((s) => s.url).sort()).toEqual([good.keys.endpoint, flaky.keys.endpoint].sort());
    expect((await deliveryRow(t))!.sent_at).toBeUndefined();
    const retries = (await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())).filter(
      (s) => s.name.includes("webReminders") && s.name.includes("send") && (s.args[0] as { attempt: number }).attempt === 2,
    );
    expect(retries.length).toBe(1);

    sent = [];
    statusByUrl = {};
    expect(await t.action(internal.webReminders.send, { ...args, attempt: 2 } as never)).toEqual({ sent: 1 });
    expect(sent.map((s) => s.url)).toEqual([flaky.keys.endpoint]);
    expect((await deliveryRow(t))!.sent_at).toBeDefined();
  });
});

describe("broadcasts", () => {
  test("a broadcast queues a push per recipient and schedules the sender once", async () => {
    // A mutation may schedule at most 1,000 functions, so one per recipient would fail a large broadcast.
    const t = convexTest(schema, modules);
    const admin = await addUser(t, { role: "admin" });
    const recipients = await Promise.all([addUser(t), addUser(t), addUser(t)]);

    const result = await holdingScheduled(t, () =>
      admin.as.mutation(api.admin.sendBroadcast, {
        title: "New version",
        body: "Update Tidex",
        target: "specific",
        specific_user_ids: recipients.map((r) => r.id),
      }),
    );

    expect(result.success).toBe(true);
    const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    expect(scheduled.filter((s) => s.name.includes("push") && s.name.includes("run")).length).toBe(1);
    const queued = await t.run((ctx) => ctx.db.query("notifications_outbox").collect());
    expect(queued.map((n) => n.recipient_id).sort()).toEqual(recipients.map((r) => r.id).sort());
  });
});
