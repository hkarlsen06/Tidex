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
