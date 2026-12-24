import { afterEach, expect, setSystemTime, test } from "bun:test";
import { convexTest } from "convex-test";
import { exportPKCS8, generateKeyPair } from "jose";
import { internal } from "../convex/_generated/api";
import schema from "../convex/schema";

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);
const VARS = ["APNS_KEY_ID", "APNS_TEAM_ID", "APNS_PRIVATE_KEY", "APNS_RECIPIENTS"] as const;
const saved = VARS.map((name) => [name, process.env[name]] as const);
const realFetch = globalThis.fetch;
afterEach(() => {
  setSystemTime();
  globalThis.fetch = realFetch;
  for (const [name, value] of saved) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

test("a pass reads the devices in pages and starts an activity on one from every page", async () => {
  const { privateKey } = await generateKeyPair("ES256", { extractable: true });
  Object.assign(process.env, { APNS_KEY_ID: "key", APNS_TEAM_ID: "team", APNS_PRIVATE_KEY: await exportPKCS8(privateKey), APNS_RECIPIENTS: "all" });
  const pushed: string[] = [];
  globalThis.fetch = (async (url: string) => {
    pushed.push(url.split("/").at(-1)!);
    return new Response("");
  }) as unknown as typeof fetch;

  const t = convexTest(schema, modules);
  const now = new Date();
  const iso = now.toISOString();
  const day = (offset: number) => new Date(now.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
  await t.run(async (ctx) => {
    // Enough phones for a second page. Only the first and the last owner are at work.
    for (let i = 0; i <= 200; i++) {
      await ctx.db.insert("push_devices", {
        id: `device-${i}`, user_id: `user-${i}`, fcm_token: `fcm-${i}`, platform: "ios", live_activity_push_to_start_token: `token-${i}`,
        time_zone: "UTC", last_seen_at: iso, created_at: iso, updated_at: iso,
      });
    }
    for (const user of ["user-0", "user-200"]) {
      for (const offset of [-1, 0]) {
        await ctx.db.insert("user_shifts", {
          id: `${user}-${offset}`, user_id: user, job_id: "job", shift_date: day(offset), start_time: "00:00", end_time: "24:00", updated_at: iso, revision: 1,
        });
      }
    }
  });

  expect((await t.query(internal.liveActivities.inputs, { cursor: null })).done).toBe(false);
  expect(await t.action(internal.liveActivities.run, {})).toMatchObject({ devices: 201, started: 2, failed: 0 });
  expect(pushed.sort()).toEqual(["token-0", "token-200"]);
});

test("a start whose update token never arrived stops blocking the device once its shift is over", async () => {
  const { privateKey } = await generateKeyPair("ES256", { extractable: true });
  Object.assign(process.env, { APNS_KEY_ID: "key", APNS_TEAM_ID: "team", APNS_PRIVATE_KEY: await exportPKCS8(privateKey), APNS_RECIPIENTS: "all" });
  const pushed: string[] = [];
  globalThis.fetch = (async (url: string) => {
    pushed.push(url.split("/").at(-1)!);
    return new Response("");
  }) as unknown as typeof fetch;

  const t = convexTest(schema, modules);
  const now = new Date();
  const iso = now.toISOString();
  const day = (offset: number) => new Date(now.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
  await t.run(async (ctx) => {
    for (const user of ["ended", "running"]) {
      await ctx.db.insert("push_devices", {
        id: `device-${user}`, user_id: user, fcm_token: `fcm-${user}`, platform: "ios", live_activity_push_to_start_token: `token-${user}`,
        time_zone: "UTC", last_seen_at: iso, created_at: iso, updated_at: iso,
      });
      // One of these two is running whatever the time of day.
      for (const offset of [-1, 0]) {
        await ctx.db.insert("user_shifts", {
          id: `${user}-a-${offset}`, user_id: user, job_id: "job", shift_date: day(offset), start_time: "00:00", end_time: "24:00", updated_at: iso, revision: 1,
        });
      }
    }
    // Yesterday's start was sent, and the phone never reported the activity.
    await ctx.db.insert("user_shifts", {
      id: "ended-old", user_id: "ended", job_id: "job", shift_date: day(-1), start_time: "08:00", end_time: "09:00", updated_at: iso, revision: 1,
    });
    // This shift still runs, but one that sorts before it is the ongoing shift.
    for (const offset of [-1, 0]) {
      await ctx.db.insert("user_shifts", {
        id: `running-b-${offset}`, user_id: "running", job_id: "job", shift_date: day(offset), start_time: "00:00", end_time: "24:00", updated_at: iso, revision: 1,
      });
    }
    for (const [device, shift] of [["device-ended", "ended-old"], ["device-running", "running-b-0"]] as const) {
      await ctx.db.insert("live_activity_deliveries", {
        id: `delivery-${device}`, push_device_id: device, shift_id: shift, status: "starting", start_sent_at: iso, attempts: 1, created_at: iso, updated_at: iso,
      });
    }
  });

  // The first pass closes the dead delivery, and the next one starts the shift that runs now.
  expect(await t.action(internal.liveActivities.run, {})).toMatchObject({ started: 0, waitingForUpdateToken: 1 });
  expect(await t.action(internal.liveActivities.run, {})).toMatchObject({ started: 1, waitingForUpdateToken: 1 });
  expect(pushed).toEqual(["token-ended"]);
});

test("a shift starts its activity in time zones where its date is two days behind or one ahead of UTC's", async () => {
  const { privateKey } = await generateKeyPair("ES256", { extractable: true });
  Object.assign(process.env, { APNS_KEY_ID: "key", APNS_TEAM_ID: "team", APNS_PRIVATE_KEY: await exportPKCS8(privateKey), APNS_RECIPIENTS: "all" });
  const pushed: string[] = [];
  globalThis.fetch = (async (url: string) => {
    pushed.push(url.split("/").at(-1)!);
    return new Response("");
  }) as unknown as typeof fetch;

  for (const { at, time_zone, shift_date, start_time, end_time } of [
    // 16:00 on 9 June in Honolulu, in a shift that began the evening before.
    { at: "2026-06-10T02:00:00.000Z", time_zone: "Pacific/Honolulu", shift_date: "2026-06-08", start_time: "20:00", end_time: "18:00" },
    // 01:00 on 11 June in Tonga.
    { at: "2026-06-10T12:00:00.000Z", time_zone: "Pacific/Tongatapu", shift_date: "2026-06-11", start_time: "00:00", end_time: "08:00" },
  ]) {
    setSystemTime(new Date(at));
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      await ctx.db.insert("push_devices", {
        id: "device", user_id: "user", fcm_token: "fcm", platform: "ios", live_activity_push_to_start_token: time_zone,
        time_zone, last_seen_at: at, created_at: at, updated_at: at,
      });
      await ctx.db.insert("user_shifts", {
        id: "shift", user_id: "user", job_id: "job", shift_date, start_time, end_time, updated_at: at, revision: 1,
      });
    });
    expect(await t.action(internal.liveActivities.run, {})).toMatchObject({ started: 1 });
  }
  expect(pushed).toEqual(["Honolulu", "Tongatapu"]);
});

test("the purge deletes closed deliveries 30 days after their last update and keeps open ones", async () => {
  const now = new Date("2026-06-10T12:00:00.000Z");
  setSystemTime(now);
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    for (const [status, age] of [
      ["starting", 31], ["active", 31], ["ending", 31], ["ended", 31], ["failed", 31], ["ended", 29], ["failed", 29],
    ] as const) {
      const at = new Date(now.getTime() - age * 86_400_000).toISOString();
      await ctx.db.insert("live_activity_deliveries", {
        id: `${status}-${age}`, push_device_id: "device", shift_id: `shift-${status}-${age}`, status, attempts: 1, created_at: at, updated_at: at,
      });
    }
  });

  await t.mutation(internal.maintenance.purgeLiveActivityDeliveries, {});
  const left = await t.run((ctx) => ctx.db.query("live_activity_deliveries").collect());
  expect(left.map((d) => d.id).sort()).toEqual(["active-31", "ended-29", "ending-31", "failed-29", "starting-31"]);
});
