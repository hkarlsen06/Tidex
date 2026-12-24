import { expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

async function fixture() {
  const t = convexTest(schema, modules);
  const user_id = "legacy";
  await t.run(async (ctx) => {
    await ctx.db.insert("users", { id: user_id, clerk_user_id: "main", created_at: new Date().toISOString(), revision: 1 });
    for (const provider of ["google", "apple"] as const) {
      await ctx.db.insert("legacy_identities", { user_id, provider, sub: "external" });
    }
  });
  const owner = t.withIdentity({ subject: "main" });
  const link = (provider: string) => t.mutation(internal.users.linkOrCreate, {
    clerk_user_id: provider, accounts: [{ provider: `oauth_${provider}`, provider_user_id: "external" }],
  });
  const job = () => t.query(internal.account.job, { user_id });
  return { t, user_id, owner, link, job };
}

test("a provider linked before deletion stays in the job even after its alias row is gone", async () => {
  const { t, user_id, owner, link, job } = await fixture();
  expect(await link("google")).toBe(user_id);
  await owner.mutation(internal.account.begin, {});
  await t.mutation(internal.account.step, { user_id, first: true });
  expect((await job())?.clerk_user_ids.sort()).toEqual(["google", "main"]);
  await expect(link("google")).rejects.toThrow(/account_deleted/);
});

test("a new provider cannot join an account after deletion starts", async () => {
  const { t, owner, link } = await fixture();
  await owner.mutation(internal.account.begin, {});
  for (const provider of ["apple", "google"]) {
    await expect(link(provider)).rejects.toThrow(/account_deleted/);
    expect(await t.withIdentity({ subject: provider }).query(api.users.current, {})).toBeNull();
  }
});

test("a signed-out deletion request cannot start a job", async () => {
  const { t, job } = await fixture();
  await expect(t.action(api.account.deleteAccount, {})).rejects.toThrow(/forbidden/);
  expect(await job()).toBeNull();
});

test("a deletion that stops before its first batch and resumes later is audited once", async () => {
  const { t, user_id, owner } = await fixture();
  const audited = () => t.run(async (ctx) =>
    (await ctx.db.query("admin_audit_log").collect()).filter((row) => row.action === "user_deleted_self" && row.target_user_id === user_id).length);
  const realFetch = globalThis.fetch;
  const savedKey = process.env.CLERK_SECRET_KEY;
  process.env.CLERK_SECRET_KEY = "test";
  globalThis.fetch = (async () => Response.json({ deleted: true })) as unknown as typeof fetch;
  try {
    // The app's request dies after the job is saved. A second tap finds the job already there.
    await owner.mutation(internal.account.begin, {});
    await owner.mutation(internal.account.begin, {});
    expect(await audited()).toBe(1);

    // crons.ts resumes the stalled job without the person.
    await t.action(internal.account.process, { user_id });
    expect(await t.run((ctx) => ctx.db.query("users").collect())).toEqual([]);
    expect(await audited()).toBe(1);
  } finally {
    globalThis.fetch = realFetch;
    if (savedKey === undefined) delete process.env.CLERK_SECRET_KEY;
    else process.env.CLERK_SECRET_KEY = savedKey;
  }
});
