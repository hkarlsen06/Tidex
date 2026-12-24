import { expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";

// A monthly goal is an income figure. A friend who may not see earnings must not get it,
// while the payday settings their calendar needs stay.

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

const uuid = () => crypto.randomUUID();
const now = () => new Date().toISOString();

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

test("a friend gets the owner's goals only while the owner shares earnings", async () => {
  const t = convexTest(schema, modules);
  const addUser = async () => {
    const id = uuid();
    await t.run((ctx) => ctx.db.insert("users", { id, clerk_user_id: `user_${id}`, created_at: now(), revision: 1 }));
    return { id, as: t.withIdentity({ subject: `user_${id}`, sid: `sess_${id}` }) };
  };
  const owner = await addUser();
  const friend = await addUser();
  const jobId = uuid();
  await t.run(async (ctx) => {
    await ctx.db.insert("user_settings", {
      user_id: owner.id, monthly_goal: 30000, monthly_goals_by_month: { "2026-12": 35000 }, payroll_day: 15, half_tax_month: 12, currency: "NOK",
      theme: "system", calendar_animation_style: "horizontal", calendar_content_color_style: "workplace", default_startup_tab: "home",
      show_dashboard_clock_buttons: true, ai_data_sharing_enabled: false, wagey_showcase_seen: false, updated_at: now(), revision: 1,
    });
    await ctx.db.insert("jobs", {
      id: jobId, user_id: owner.id, name: "Café", is_default: true, sort_order: 0, payroll_day: 20, monthly_goal: 20000, currency: "NOK",
      created_at: now(), updated_at: now(), revision: 2,
    });
  });
  await holdingScheduled(() => t.mutation(internal.sharing.startShare, { owner_id: owner.id, target_id: friend.id, show_earnings: false }));

  const month = () => friend.as.query(api.sharing.sharedMonth, { owner_id: owner.id, year: 2026, month: 12 });
  const preview = async () => (await friend.as.query(api.sharing.friendsBootstrap, {})).previewPayloads[0]!;
  for (const payload of [await month(), await preview()]) {
    expect(payload).toMatchObject({
      show_earnings: false,
      settings: { monthly_goal: null, monthly_goals_by_month: null, payroll_day: 15, half_tax_month: 12, currency: "NOK" },
      jobs: [{ id: jobId, name: "Café", monthly_goal: null, payroll_day: 20 }],
    });
    expect(JSON.stringify(payload)).not.toMatch(/20000|30000|35000/);
  }

  await owner.as.mutation(api.sharing.updateMyShare, { viewer_id: friend.id, show_earnings: true });
  expect(await month()).toMatchObject({
    settings: { monthly_goal: 35000, monthly_goals_by_month: { "2026-12": 35000 }, payroll_day: 15 },
    jobs: [{ id: jobId, monthly_goal: 20000 }],
  });
  expect((await preview()).settings).toMatchObject({ monthly_goal: 30000, monthly_goals_by_month: { "2026-12": 35000 } });
});
