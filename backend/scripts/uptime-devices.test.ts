import { afterEach, expect, test } from "bun:test";
import { convexTest } from "convex-test";
import schema from "../convex/schema";

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

const OWNER = "032d8c2a-9af6-4777-99f0-24e2c4058bf3";
const TOKEN = "relay-secret";

afterEach(() => {
  delete process.env.UPTIME_DEVICES_TOKEN;
});

async function withDevices() {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    const now = new Date().toISOString();
    const device = (user_id: string, apns_token: string, device_model: string) =>
      ctx.db.insert("push_devices", {
        id: crypto.randomUUID(), user_id, fcm_token: crypto.randomUUID(), platform: "ios", device_model,
        apns_token, apns_environment: "production", time_zone: "Europe/Oslo",
        last_seen_at: now, created_at: now, updated_at: now,
      });
    await device(OWNER, "a".repeat(64), "iPhone");
    await device(OWNER, "b".repeat(64), "iPad");
    await device(crypto.randomUUID(), "c".repeat(64), "iPhone");
  });
  return t;
}

const get = (t: Awaited<ReturnType<typeof withDevices>>, authorization?: string) =>
  t.fetch("/uptime/devices", { headers: authorization === undefined ? {} : { Authorization: authorization } });

test("the uptime relay gets the owner's iPhones with the right token", async () => {
  process.env.UPTIME_DEVICES_TOKEN = TOKEN;
  const response = await get(await withDevices(), `Bearer ${TOKEN}`);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const snapshot = await response.json();
  expect(snapshot).toMatchObject({ owner_id: OWNER, source: "convex" });
  expect(snapshot.devices).toEqual([{ token: "a".repeat(64), environment: "production" }]);
});

test("a missing or wrong token gets 401 and no devices", async () => {
  process.env.UPTIME_DEVICES_TOKEN = TOKEN;
  const t = await withDevices();
  for (const authorization of [undefined, "", TOKEN, `Bearer ${TOKEN}x`, `Bearer ${TOKEN.slice(1)}`, `bearer ${TOKEN}`]) {
    const response = await get(t, authorization);
    expect(response.status).toBe(401);
    expect(await response.text()).not.toContain("a".repeat(64));
  }
});

test("the route refuses everyone while the token is unset", async () => {
  const t = await withDevices();
  for (const authorization of [undefined, "Bearer ", "Bearer undefined"]) {
    expect((await get(t, authorization)).status).toBe(503);
  }
});
