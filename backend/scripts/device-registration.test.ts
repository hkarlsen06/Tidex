import { afterEach, expect, setSystemTime, test } from "bun:test";
import { createHmac } from "node:crypto";
import { convexTest } from "convex-test";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

afterEach(() => setSystemTime());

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
