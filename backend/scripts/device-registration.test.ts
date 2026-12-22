import { afterEach, expect, setSystemTime, test } from "bun:test";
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
