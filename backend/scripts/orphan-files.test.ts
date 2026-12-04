import { afterEach, expect, setSystemTime, test } from "bun:test";
import { convexTest } from "convex-test";
import { internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

const HOUR = 3_600_000;
const start = Date.parse("2026-12-01T00:00:00Z");

afterEach(() => setSystemTime());

test("the daily sweep deletes only unreferenced files one to three days old", async () => {
  const t = convexTest(schema, modules);
  const store = (at: number) => {
    setSystemTime(new Date(at));
    return t.run(async (ctx) => await ctx.storage.store(new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" })));
  };
  const exists = (id: Id<"_storage">) => t.run(async (ctx) => (await ctx.db.system.get(id)) !== null);

  setSystemTime(new Date(start - 6 * 24 * HOUR));
  await t.run(async (ctx) => {
    await ctx.db.insert("upload_sweep", { swept_through: start - 24 * HOUR });
  });
  const tooOld = await store(start - 5 * 24 * HOUR);
  const orphan = await store(start);
  const picture = await store(start + HOUR);
  const fresh = await store(start + 47 * HOUR);
  await t.run(async (ctx) => {
    await ctx.db.insert("user_settings", {
      user_id: crypto.randomUUID(),
      profile_picture_storage_id: picture,
      monthly_goals_by_month: {},
      theme: "system",
      calendar_animation_style: "horizontal",
      calendar_content_color_style: "workplace",
      default_startup_tab: "home",
      show_dashboard_clock_buttons: true,
      ai_data_sharing_enabled: false,
      wagey_showcase_seen: false,
      updated_at: new Date(start).toISOString(),
      revision: 1,
    });
  });

  setSystemTime(new Date(start + 48 * HOUR));
  await t.mutation(internal.maintenance.purgeOrphanFiles, {});

  expect(await exists(orphan)).toBe(false);
  expect(await exists(picture)).toBe(true);
  expect(await exists(fresh)).toBe(true);
  expect(await exists(tooOld)).toBe(true);
});

test("a sweep that missed days still reaches an orphan older than three days, and never a file from before web uploads", async () => {
  const t = convexTest(schema, modules);
  const store = (at: number) => {
    setSystemTime(new Date(at));
    return t.run(async (ctx) => await ctx.storage.store(new Blob([new Uint8Array([1])], { type: "image/jpeg" })));
  };
  const exists = (id: Id<"_storage">) => t.run(async (ctx) => (await ctx.db.system.get(id)) !== null);

  const before = await store(start - 2 * 24 * HOUR);
  setSystemTime(new Date(start));
  await t.run(async (ctx) => {
    await ctx.db.insert("upload_sweep", { swept_through: start });
  });
  const orphan = await store(start + HOUR);

  setSystemTime(new Date(start + 10 * 24 * HOUR));
  await t.mutation(internal.maintenance.purgeOrphanFiles, {});

  expect(await exists(orphan)).toBe(false);
  expect(await exists(before)).toBe(true);
  expect((await t.run(async (ctx) => await ctx.db.query("upload_sweep").first()))!.swept_through).toBe(start + 9 * 24 * HOUR);
});
