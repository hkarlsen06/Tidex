import { expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { internal } from "../convex/_generated/api";
import schema from "../convex/schema";

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

// legacy_purge.py deletes the Supabase data of every GoTrue user this leaves out.
test("legacyUserIds lists the GoTrue uuid of every account, across pages", async () => {
  const t = convexTest(schema, modules);
  const migrated = Array.from({ length: 1001 }, () => crypto.randomUUID());
  await t.run(async (ctx) => {
    for (const id of migrated) {
      await ctx.db.insert("users", { id, supabase_user_id: id, created_at: new Date().toISOString(), revision: 1 });
    }
    await ctx.db.insert("users", { id: crypto.randomUUID(), created_at: new Date().toISOString(), revision: 1 });
  });
  const ids: string[] = [];
  let cursor: string | null = null;
  for (;;) {
    const page: { ids: string[]; cursor: string; done: boolean } = await t.query(internal.account.legacyUserIds, { cursor });
    ids.push(...page.ids);
    if (page.done) break;
    cursor = page.cursor;
  }
  expect(ids.sort()).toEqual(migrated.sort());
});
