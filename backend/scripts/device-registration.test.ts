import { afterEach, expect, setSystemTime, test } from "bun:test";
import { createHmac } from "node:crypto";
import { convexTest } from "convex-test";
import { exportPKCS8, generateKeyPair } from "jose";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

const realFetch = globalThis.fetch;
const savedEnv = { ...process.env };
afterEach(() => {
  setSystemTime();
  globalThis.fetch = realFetch;
  process.env = { ...savedEnv };
});

test("a reconnect coalesces duplicate registrations but rotates both tokens immediately", async () => {
  const t = convexTest(schema, modules);
  const now = new Date("2026-12-22T09:00:00Z");
  setSystemTime(now);
  await t.run((ctx) => ctx.db.insert("users", { id: "u", clerk_user_id: "clerk", created_at: now.toISOString(), revision: 1 }));
  const phone = t.withIdentity({ subject: "clerk" });
  const device = () => t.run((ctx) => ctx.db.query("push_devices").unique());
  const push = { platform: "ios" as const, device_id: "phone", apns_token: "a".repeat(64) };
  const live = { device_id: "phone", push_to_start_token: "b".repeat(64), time_zone: "Europe/Oslo" };
  await phone.mutation(api.devices.registerPush, push);
  await phone.mutation(api.devices.registerLiveActivityDevice, live);
  const registered = await device();

  setSystemTime(now.getTime() + 1000);
  expect(await phone.mutation(api.devices.registerPush, push)).toEqual({ success: true, action: "updated" });
  expect(await phone.mutation(api.devices.registerLiveActivityDevice, live)).toBeNull();
  expect(await device()).toEqual(registered);

  await phone.mutation(api.devices.registerPush, { ...push, apns_token: "c".repeat(64) });
  await phone.mutation(api.devices.registerLiveActivityDevice, { ...live, push_to_start_token: "d".repeat(64) });
  expect(await device()).toMatchObject({
    id: registered!.id, apns_token: "c".repeat(64), live_activity_push_to_start_token: "d".repeat(64),
  });

  setSystemTime(now.getTime() + 120_000);
  await phone.mutation(api.devices.registerPush, { ...push, apns_token: "c".repeat(64) });
  expect((await device())?.last_seen_at).toBe(new Date().toISOString());
});

test("a Clerk session that ended elsewhere takes the phone registered under it", async () => {
  const secret = `whsec_${Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString("base64")}`;
  const saved = process.env.CLERK_WEBHOOK_SECRET;
  process.env.CLERK_WEBHOOK_SECRET = secret;
  try {
    const sessionEnded = (type: string, sessionId: string) => {
      const body = JSON.stringify({ object: "event", type, data: { object: "session", id: sessionId } });
      const id = `msg_${crypto.randomUUID()}`;
      const timestamp = String(Math.floor(Date.now() / 1000));
      const signature = createHmac("sha256", Buffer.from(secret.slice("whsec_".length), "base64")).update(`${id}.${timestamp}.${body}`).digest("base64");
      return { method: "POST", headers: { "svix-id": id, "svix-timestamp": timestamp, "svix-signature": `v1,${signature}` }, body };
    };
    const t = convexTest(schema, modules);
    const created_at = new Date().toISOString();
    await t.run(async (ctx) => {
      await ctx.db.insert("users", { id: "u", clerk_user_id: "clerk", created_at, revision: 1 });
      await ctx.db.insert("users", { id: "friend", clerk_user_id: "clerk_friend", created_at, revision: 2 });
    });
    const lost = t.withIdentity({ subject: "clerk", sid: "sess_lost" });
    const lostPush = { platform: "ios" as const, device_id: "lost", apns_token: "a".repeat(64) };
    await lost.mutation(api.devices.registerPush, lostPush);
    await lost.mutation(api.devices.registerLiveActivityDevice, { device_id: "lost", push_to_start_token: "b".repeat(64), time_zone: "Europe/Oslo" });
    await lost.mutation(api.devices.registerLiveActivityUpdateToken, { device_id: "lost", shift_id: "shift", activity_id: "activity", push_token: "c".repeat(64) });
    await t.withIdentity({ subject: "clerk_friend", sid: "sess_friend" }).mutation(api.devices.registerPush, { platform: "ios", device_id: "friend", apns_token: "d".repeat(64) });
    const phones = () => t.run(async (ctx) => (await ctx.db.query("push_devices").collect()).map((d) => d.device_id).sort());
    expect(await phones()).toEqual(["friend", "lost"]);

    // Log out everywhere, from the web or another phone, revokes the lost phone's session.
    expect((await t.fetch("/clerk-webhook", sessionEnded("session.revoked", "sess_lost"))).status).toBe(204);
    expect(await phones()).toEqual(["friend"]);
    expect(await t.run((ctx) => ctx.db.query("live_activity_deliveries").collect())).toEqual([]);

    // The lost phone's token still passes for up to a minute, and an open app registers again.
    await expect(lost.mutation(api.devices.registerPush, lostPush)).rejects.toThrow(/session_ended/);
    expect(await phones()).toEqual(["friend"]);

    // The same phone signed in again belongs to its new session. A late event for an older one leaves it.
    await t.withIdentity({ subject: "clerk", sid: "sess_first" }).mutation(api.devices.registerPush, lostPush);
    await t.withIdentity({ subject: "clerk", sid: "sess_second" }).mutation(api.devices.registerPush, lostPush);
    expect((await t.fetch("/clerk-webhook", sessionEnded("session.removed", "sess_first"))).status).toBe(204);
    expect(await phones()).toEqual(["friend", "lost"]);
  } finally {
    if (saved === undefined) delete process.env.CLERK_WEBHOOK_SECRET;
    else process.env.CLERK_WEBHOOK_SECRET = saved;
  }
});

const OLD = "a".repeat(64);
const NEW = "b".repeat(64);

/** One user with APNs configured. `push` sends them a notification, and `apns` answers for each device token. */
async function apnsFixture() {
  const { privateKey } = await generateKeyPair("ES256", { extractable: true });
  Object.assign(process.env, { APNS_KEY_ID: "key", APNS_TEAM_ID: "team", APNS_PRIVATE_KEY: await exportPKCS8(privateKey), APNS_RECIPIENTS: "all" });
  for (const name of ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "APNS_SANDBOX_KEY_ID", "APNS_SANDBOX_PRIVATE_KEY"]) delete process.env[name];
  const t = convexTest(schema, modules);
  await t.run((ctx) => ctx.db.insert("users", { id: "u", clerk_user_id: "clerk", created_at: new Date().toISOString(), revision: 1 }));
  const user = t.withIdentity({ subject: "clerk" });
  const register = (device_id: string, apns_token: string) => user.mutation(api.devices.registerPush, { platform: "ios", device_id, apns_token });
  const push = async (apns: (token: string) => number | Promise<number>) => {
    globalThis.fetch = (async (url: string) => {
      const status = await apns(url.split("/").at(-1)!);
      return new Response(status === 410 ? JSON.stringify({ reason: "Unregistered" }) : null, { status });
    }) as unknown as typeof fetch;
    const now = new Date().toISOString();
    await t.run((ctx) => ctx.db.insert("notifications_outbox", {
      id: crypto.randomUUID(), recipient_id: "u", notification_type: "admin_broadcast", title: "Tidex", body: "News", data_payload: {},
      idempotency_key: crypto.randomUUID(), status: "pending", due_at: now, attempts: 0, created_at: now, updated_at: now,
    }));
    await t.action(internal.push.run, {});
  };
  const registrations = () => t.run(async (ctx) =>
    (await ctx.db.query("push_devices").collect())
      .map((d) => ({ device_id: d.device_id, apns_token: d.apns_token ?? null, start_token: d.live_activity_push_to_start_token ?? null }))
      .sort((a, b) => (a.device_id ?? "").localeCompare(b.device_id ?? "")));
  return { t, user, register, push, registrations };
}

test("each of a user's iPhones keeps its own registration", async () => {
  const { register, registrations } = await apnsFixture();
  await register("iphone", OLD);
  expect(await register("ipad", NEW)).toEqual({ success: true, action: "inserted" });
  expect(await registrations()).toEqual([
    { device_id: "ipad", apns_token: NEW, start_token: null },
    { device_id: "iphone", apns_token: OLD, start_token: null },
  ]);
});

test("a reinstall leaves one registration once APNs reports the old token dead", async () => {
  const { register, push, registrations } = await apnsFixture();
  // A reinstall changes identifierForVendor, which the app sends as its device id.
  await register("before", OLD);
  await register("after", NEW);
  expect((await registrations()).map((d) => d.device_id)).toEqual(["after", "before"]);

  await push((token) => (token === OLD ? 410 : 200));
  expect(await registrations()).toEqual([{ device_id: "after", apns_token: NEW, start_token: null }]);
});

test("a token registered while a push is in flight outlives the report of the old one", async () => {
  const { register, push, registrations } = await apnsFixture();
  await register("phone", OLD);
  await push(async () => {
    await register("phone", NEW);
    return 410;
  });
  expect(await registrations()).toEqual([{ device_id: "phone", apns_token: NEW, start_token: null }]);
});

test("a token comes back under a new device id to the row that lost it", async () => {
  const { t, user, register, push, registrations } = await apnsFixture();
  const start = "c".repeat(64);
  await register("before", OLD);
  await user.mutation(api.devices.registerLiveActivityDevice, { device_id: "before", push_to_start_token: start, time_zone: "Europe/Oslo" });
  // The row keeps its push-to-start token, so it stays, still named after the alert token.
  await push(() => 410);
  expect(await registrations()).toEqual([{ device_id: "before", apns_token: null, start_token: start }]);

  expect(await register("after", OLD)).toEqual({ success: true, action: "updated" });
  expect(await registrations()).toEqual([{ device_id: "after", apns_token: OLD, start_token: start }]);

  // A dead push-to-start token is compared the same way, and takes a row with nothing left.
  await push(() => 410);
  const row = (await t.run((ctx) => ctx.db.query("push_devices").unique()))!;
  const now = new Date().toISOString();
  const starting = (id: string) => t.run((ctx) => ctx.db.insert("live_activity_deliveries", {
    id, push_device_id: row.id, shift_id: id, status: "starting", attempts: 1, created_at: now, updated_at: now,
  }));
  await starting("first");
  const failStart = (delivery_id: string, push_to_start_token: string) =>
    t.mutation(internal.liveActivities.failStart, { delivery_id, error: "APNs rejected Live Activity start", invalidate_token: true, push_to_start_token });
  await failStart("first", "d".repeat(64));
  expect(await registrations()).toEqual([{ device_id: "after", apns_token: null, start_token: start }]);
  await starting("second");
  await failStart("second", start);
  expect(await registrations()).toEqual([]);
  expect(await t.run((ctx) => ctx.db.query("live_activity_deliveries").collect())).toEqual([]);
});

test("a phone that signed out offline removes its own registration later, without a session", async () => {
  const t = convexTest(schema, modules);
  await t.run((ctx) => ctx.db.insert("users", { id: "u", clerk_user_id: "clerk", created_at: new Date().toISOString(), revision: 1 }));
  const push = { platform: "ios" as const, device_id: "phone", apns_token: OLD };
  const signedIn = t.withIdentity({ subject: "clerk", sid: "sess_old" });
  await signedIn.mutation(api.devices.registerPush, push);
  await signedIn.mutation(api.devices.registerLiveActivityDevice, { device_id: "phone", push_to_start_token: "c".repeat(64), time_zone: "Europe/Oslo" });
  await signedIn.mutation(api.devices.registerLiveActivityUpdateToken, { device_id: "phone", shift_id: "shift", activity_id: "activity", push_token: "d".repeat(64) });
  const rows = () => t.run(async (ctx) => (await ctx.db.query("push_devices").collect()).length);
  const mine = { device_id: "phone", apns_token: OLD, clerk_session_id: "sess_old" };

  // Each of the three has to match the same row, and the answer never says whether one did.
  for (const wrong of [{ device_id: "other" }, { apns_token: NEW }, { clerk_session_id: "sess_guess" }]) {
    expect(await t.mutation(api.devices.forgetSignedOutDevice, { ...mine, ...wrong })).toBeNull();
  }
  expect(await rows()).toBe(1);

  expect(await t.mutation(api.devices.forgetSignedOutDevice, mine)).toBeNull();
  expect(await rows()).toBe(0);
  expect(await t.run((ctx) => ctx.db.query("live_activity_deliveries").collect())).toEqual([]);

  // Someone signed in on the phone before the retry arrived. Their registration stays.
  await t.withIdentity({ subject: "clerk", sid: "sess_new" }).mutation(api.devices.registerPush, push);
  await t.mutation(api.devices.forgetSignedOutDevice, mine);
  expect(await rows()).toBe(1);
});
