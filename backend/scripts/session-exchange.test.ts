import { afterEach, expect, setSystemTime, test } from "bun:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { convexTest } from "convex-test";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

const realFetch = globalThis.fetch;
const originalKeys = { GOTRUE_JWKS: process.env.GOTRUE_JWKS, CLERK_SECRET_KEY: process.env.CLERK_SECRET_KEY };
afterEach(() => {
  globalThis.fetch = realFetch;
  setSystemTime();
  for (const [name, value] of Object.entries(originalKeys)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

async function fixture() {
  const t = convexTest(schema, modules);
  await t.run((ctx) => ctx.db.insert("users", {
    id: "tidex", supabase_user_id: "legacy", clerk_user_id: "clerk", created_at: new Date().toISOString(), revision: 1,
  }));
  const { privateKey, publicKey } = await generateKeyPair("ES256");
  process.env.GOTRUE_JWKS = JSON.stringify({ keys: [{ ...await exportJWK(publicKey), kid: "test" }] });
  process.env.CLERK_SECRET_KEY = "test";
  const token = (iat: number) => new SignJWT({ session_id: "session", role: "authenticated" })
    .setProtectedHeader({ alg: "ES256", kid: "test" })
    .setIssuer("https://api.tidex.no/auth/v1").setAudience("authenticated").setSubject("legacy")
    .setIssuedAt(iat).setExpirationTime(iat + 3600).sign(privateKey);
  const exchange = (access_token: string) => t.action(api.sessionExchange.exchange, { access_token });
  return { t, token, exchange };
}

test("only one exchange of the same GoTrue access token can issue a ticket", async () => {
  const { t, token, exchange } = await fixture();
  globalThis.fetch = (async () => Response.json({ token: "ticket" })) as unknown as typeof fetch;
  const now = Math.floor(Date.now() / 1000);
  const access = await token(now);
  const results = await Promise.allSettled([exchange(access), exchange(access)]);
  expect(results.filter((r) => r.status === "fulfilled")).toEqual([{ status: "fulfilled", value: { ticket: "ticket" } }]);
  const refused = results.find((r) => r.status === "rejected")!;
  expect(refused.reason.data.message).toContain("Refresh");
  // A code would tell iOS to discard the GoTrue session.
  expect(refused.reason.data.code).toBeUndefined();

  await t.mutation(internal.maintenance.purgeExchangedTokens, {});
  await expect(exchange(access)).rejects.toThrow(/Refresh/);
  setSystemTime((now + 3601) * 1000);
  await t.mutation(internal.maintenance.purgeExchangedTokens, {});
  expect(await t.run((ctx) => ctx.db.query("exchanged_gotrue_tokens").first())).toBeNull();
  await expect(exchange(access)).rejects.toThrow(/invalid_token/);
});

test("a lost Clerk response requires a refresh but the same session can recover", async () => {
  const { token, exchange } = await fixture();
  const now = Math.floor(Date.now() / 1000);
  const access = await token(now);
  globalThis.fetch = (async () => { throw new Error("timeout"); }) as unknown as typeof fetch;
  await expect(exchange(access)).rejects.toThrow(/timeout/);
  globalThis.fetch = (async () => Response.json({ token: "new-ticket" })) as unknown as typeof fetch;
  await expect(exchange(access)).rejects.toThrow(/Refresh/);
  setSystemTime((now + 15) * 1000);
  expect(await exchange(await token(now + 15))).toEqual({ ticket: "new-ticket" });
});

test("after Log out everywhere no GoTrue session of the user signs in again", async () => {
  const { t, token, exchange } = await fixture();
  globalThis.fetch = (async () => Response.json({ token: "ticket" })) as unknown as typeof fetch;
  const now = Math.floor(Date.now() / 1000);
  const created_at = new Date().toISOString();
  await t.run(async (ctx) => {
    await ctx.db.insert("users", { id: "admin", supabase_user_id: "legacy-admin", clerk_user_id: "clerk-admin", role: "admin", created_at, revision: 2 });
    await ctx.db.insert("impersonation_sessions", {
      id: "impersonation", admin_user_id: "admin", target_user_id: "tidex", reason: "support case",
      created_at, expires_at: new Date(Date.now() + 3_600_000).toISOString(), clerk_session_id: "sess_admin",
    });
  });
  const marked = (id: string) => t.run(async (ctx) => (await ctx.db.query("users").withIndex("by_uuid", (q) => q.eq("id", id)).unique())!.legacy_sessions_ended_at !== undefined);

  // An admin who logs out everywhere while impersonating ends their own sessions, not the user's.
  await t.withIdentity({ subject: "clerk-admin", sid: "sess_admin" }).mutation(api.users.endLegacySessions, {});
  expect(await marked("admin")).toBe(true);
  expect(await marked("tidex")).toBe(false);
  expect(await exchange(await token(now))).toEqual({ ticket: "ticket" });

  await t.withIdentity({ subject: "clerk" }).mutation(api.users.endLegacySessions, {});
  // GoTrue signs a new token on every refresh, so one issued after the log-out is refused too.
  const refused = await exchange(await token(now + 60)).catch((error) => error);
  // The code tells iOS to discard the GoTrue session.
  expect(refused.data.code).toBe("logged_out");
});
