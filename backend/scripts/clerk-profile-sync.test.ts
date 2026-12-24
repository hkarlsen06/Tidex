import { afterEach, expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

const realFetch = globalThis.fetch;
const savedKey = process.env.CLERK_SECRET_KEY;
afterEach(() => {
  globalThis.fetch = realFetch;
  if (savedKey === undefined) delete process.env.CLERK_SECRET_KEY;
  else process.env.CLERK_SECRET_KEY = savedKey;
});

test("a banned user cannot refresh their name and email from Clerk", async () => {
  const t = convexTest(schema, modules);
  await t.run((ctx) => ctx.db.insert("users", { id: "u", clerk_user_id: "clerk", created_at: new Date().toISOString(), revision: 1 }));
  process.env.CLERK_SECRET_KEY = "test";
  const clerkHas = (first_name: string, email_address: string) => {
    globalThis.fetch = (async () => Response.json({
      id: "clerk", first_name, last_name: "Hansen", primary_email_address_id: "primary",
      email_addresses: [{ id: "primary", email_address, verification: { status: "verified" } }],
    })) as unknown as typeof fetch;
  };
  const user = t.withIdentity({ subject: "clerk" });
  const row = () => t.run(async (ctx) => {
    const { name, email } = (await ctx.db.query("users").unique())!;
    return { name, email };
  });

  clerkHas("Kari", "kari@example.com");
  await user.action(api.users.syncFromClerk, {});
  expect(await row()).toEqual({ name: "Kari Hansen", email: "kari@example.com" });

  await t.run(async (ctx) => ctx.db.patch((await ctx.db.query("users").unique())!._id, { banned_at: new Date().toISOString() }));
  clerkHas("Renamed", "renamed@example.com");
  await expect(user.action(api.users.syncFromClerk, {})).rejects.toThrow(/not_authorized/);
  expect(await row()).toEqual({ name: "Kari Hansen", email: "kari@example.com" });
});
