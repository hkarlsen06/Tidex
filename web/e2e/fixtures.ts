import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { clerk, setupClerkTestingToken } from "@clerk/testing/playwright";
import { test as base, type Browser, type BrowserContextOptions, expect, type Locator, type Page } from "@playwright/test";
import { ConvexHttpClient } from "convex/browser";
import { anyApi as api } from "convex/server";
import { E2E_TOKEN_COOKIE } from "./browser/token";
import { CONVEX_URL, clerkSecretKey, SHARED_BACKEND, SUPERADMIN_CLERK_ID } from "./env";
import { fakeSessionId, fakeUserId, mintToken } from "./fakeAuth";

// Calls go by name: Node cannot load backend/convex/_generated, which has no node_modules beside it.

/** Clerk test addresses: no mail is sent and the code is always 424242. */
export const TEST_CODE = "424242";
export const TEST_PASSWORD = "tidex-e2e-Passord-42";

/** The payroll revision that tests write rows with. */
export const PAYROLL = "2026-11";

export type TestUser = { id: string; email: string; password: string; firstName: string; lastName?: string };

/** Several agents run e2e against the one dev Clerk instance, so a 429 waits and retries. */
export async function clerkApi<T>(method: string, path: string, body?: unknown): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`https://api.clerk.com/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${clerkSecretKey()}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.status === 429 && attempt < 8) {
      const retryAfter = Number(response.headers.get("retry-after"));
      const waitMs = retryAfter > 0 ? retryAfter * 1000 : Math.min(1000 * 2 ** attempt, 15_000);
      await new Promise((resolve) => setTimeout(resolve, waitMs + Math.random() * 500));
      continue;
    }
    if (!response.ok) throw new Error(`Clerk ${method} ${path}: ${response.status} ${await response.text()}`);
    return (await response.json()) as T;
  }
}

type Backend = { sessionId: string; jwt: string; expiresAt: number };
/** One Backend API session per user in this worker, with the latest token minted for it. */
const backendSessions = new Map<string, Backend>();

/** Seconds a cached token must still be valid for a call to reuse it. */
const TOKEN_MARGIN_S = 15;

function jwtExpiry(jwt: string): number {
  return (JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString()) as { exp: number }).exp;
}

/** Tokens for the test's own calls on the throwaway backend, which trusts e2e tokens for any user. */
const mintedTokens = new Map<string, string>();

async function backendToken(userId: string): Promise<string> {
  if (!SHARED_BACKEND) {
    if (!mintedTokens.has(userId)) mintedTokens.set(userId, mintToken({ sub: userId, sid: fakeSessionId() }));
    return mintedTokens.get(userId)!;
  }
  let entry = backendSessions.get(userId);
  if (entry && entry.expiresAt - TOKEN_MARGIN_S > Date.now() / 1000) return entry.jwt;
  if (!entry) {
    const session = await clerkApi<{ id: string }>("POST", "/sessions", { user_id: userId });
    entry = { sessionId: session.id, jwt: "", expiresAt: 0 };
    backendSessions.set(userId, entry);
  }
  entry.jwt = (await clerkApi<{ jwt: string }>("POST", `/sessions/${entry.sessionId}/tokens`)).jwt;
  entry.expiresAt = jwtExpiry(entry.jwt);
  return entry.jwt;
}

async function revokeBackendSession(userId: string) {
  const entry = backendSessions.get(userId);
  backendSessions.delete(userId);
  if (entry) await clerkApi("POST", `/sessions/${entry.sessionId}/revoke`).catch(() => {});
}

/**
 * A Convex client signed in as the user. It uses an e2e token on the throwaway backend, else a
 * Clerk Backend API session reused across calls.
 */
export async function asUser<T>(userId: string, run: (convex: ConvexHttpClient) => Promise<T>): Promise<T> {
  const convex = new ConvexHttpClient(CONVEX_URL);
  convex.setAuth(await backendToken(userId));
  return await run(convex);
}

/**
 * Runs a write again when it lost to parallel tests' writes. They all bump one revision counter, and
 * the backend gives up after its own retries. A write that lost saved nothing, so it is safe to repeat.
 */
async function retryConflicts<T>(write: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await write();
    } catch (error) {
      if (attempt === 5 || !String(error).includes("changed while this mutation was being run")) throw error;
    }
  }
}

export function newEmail(): string {
  return `tidex-e2e-${randomUUID().slice(0, 8)}+clerk_test@example.com`;
}

/**
 * Deletes the Clerk user. Against the shared dev backend the Tidex account goes first, the way the
 * app deletes it; a throwaway backend is dropped after the run, so its rows need no cleanup.
 */
async function deleteByEmail(email: string) {
  const users = await clerkApi<{ id: string }[]>("GET", `/users?email_address=${encodeURIComponent(email)}`);
  for (const { id } of users) {
    if (SHARED_BACKEND) {
      await asUser(id, async (convex) => {
        if (await convex.query(api.users.current, {})) await convex.action(api.account.deleteAccount, {});
      }).catch(() => {});
      await revokeBackendSession(id);
    }
    await clerkApi("DELETE", `/users/${id}`).catch(() => {});
  }
}

export type Accounts = {
  /** A fresh address for a sign-up the test drives itself; deleted after the test. */
  email(): string;
  /** A user with a Tidex account, terms and onboarding as the test asks; a dev Clerk user too when signing in through Clerk. */
  create(options?: { terms?: boolean; onboarded?: boolean; firstName?: string; lastName?: string }): Promise<TestUser>;
  /** Signs the browser in, skipping the login screen, and leaves it on /sign-in for the app to move on from. */
  signIn(page: Page, user: TestUser): Promise<void>;
  /**
   * Runs `seed` with a Convex client signed in as the user and their Tidex user id, to set up
   * rows through the real mutations (call functions by name through `api`).
   */
  seed<T>(user: TestUser, seed: (convex: ConvexHttpClient, tidexUserId: string) => Promise<T>): Promise<T>;
};

/**
 * How a test signs in, set per project in playwright.config.ts. "fake" makes users that exist
 * only on the throwaway backend and signs pages in with an e2e token (e2e/browser/clerk.tsx);
 * "clerk" makes dev Clerk users and signs in through Clerk. Tests tagged @clerk run as "clerk".
 */
export type AuthMode = "fake" | "clerk";

const CSP_VIOLATION = "[e2e] CSP violation:";

export const test = base.extend<{ accounts: Accounts; auth: AuthMode }, { backendSessions: void }>({
  auth: ["clerk", { option: true }],
  // Revokes the sessions asUser left open (the superadmin's, and any user a test did not delete).
  backendSessions: [
    async ({}, use) => {
      await use();
      await Promise.all([...backendSessions.keys()].map(revokeBackendSession));
    },
    { scope: "worker", auto: true },
  ],
  accounts: async ({ auth, baseURL, browserName }, use) => {
    const emails: string[] = [];
    await use({
      email() {
        const email = newEmail();
        emails.push(email);
        return email;
      },
      async create({ terms = true, onboarded = true, firstName = "Ada", lastName = "Testesen" } = {}) {
        const email = newEmail();
        if (auth === "fake") {
          const id = fakeUserId();
          await asUser(id, async (convex) => {
            await retryConflicts(() => convex.action(api.e2e.createUser, { email, name: `${firstName} ${lastName}` }));
            if (terms) await convex.mutation(api.users.acceptTerms, {});
            if (onboarded) await convex.mutation(api.users.finishOnboarding, {});
          });
          return { id, email, password: TEST_PASSWORD, firstName, lastName };
        }
        emails.push(email);
        const user = await clerkApi<{ id: string }>("POST", "/users", {
          email_address: [email],
          password: TEST_PASSWORD,
          first_name: firstName,
          last_name: lastName,
          skip_password_checks: true,
          legal_accepted_at: new Date().toISOString(),
        });
        await asUser(user.id, async (convex) => {
          await convex.action(api.users.ensureCurrent, {});
          if (terms) await convex.mutation(api.users.acceptTerms, {});
          if (onboarded) await convex.mutation(api.users.finishOnboarding, {});
        });
        return { id: user.id, email, password: TEST_PASSWORD, firstName, lastName };
      },
      async seed(user, seed) {
        return await asUser(user.id, async (convex) => {
          const current = (await convex.query(api.users.current, {})) as { id: string } | null;
          if (!current) throw new Error(`no Tidex account for ${user.email}`);
          return await seed(convex, current.id);
        });
      },
      async signIn(page, user) {
        if (auth === "fake") {
          const name = `${user.firstName} ${user.lastName ?? "Testesen"}`;
          const token = mintToken({ sub: user.id, sid: fakeSessionId(), email: user.email, name });
          await page.context().addCookies([{ name: E2E_TOKEN_COOKIE, value: token, url: baseURL! }]);
          await page.goto("/sign-in");
          // WebKit can cancel the next navigation while it commits the sign-in redirect.
          if (browserName === "webkit") {
            await page.locator("main#main").waitFor();
            await page.waitForLoadState("networkidle");
          }
          return;
        }
        await setupClerkTestingToken({ page });
        await page.goto("/sign-in");
        for (let attempt = 0; ; attempt++) {
          try {
            await clerk.signIn({ page, emailAddress: user.email });
            return;
          } catch (error) {
            if (attempt >= 5 || !String(error).includes("Too Many Requests")) throw error;
            await page.waitForTimeout(Math.min(2000 * 2 ** attempt, 15_000) + Math.random() * 500);
          }
        }
      },
    });
    await Promise.all(emails.map((email) => deleteByEmail(email).catch(() => {})));
  },
  // `vite preview` serves the production CSP, so a violation here would be one on app.tidex.no.
  context: async ({ context }, use) => {
    const violations: string[] = [];
    context.on("console", (message) => {
      if (message.text().startsWith(CSP_VIOLATION)) violations.push(message.text());
    });
    await context.addInitScript((prefix) => {
      document.addEventListener("securitypolicyviolation", (e) => console.error(`${prefix} ${e.effectiveDirective} ${e.blockedURI} from ${e.sourceFile}:${e.lineNumber}`));
    }, CSP_VIOLATION);
    await use(context);
    expect(violations, "CSP violations").toEqual([]);
  },
  page: async ({ page }, use) => {
    await setupClerkTestingToken({ page });
    await use(page);
  },
});

export { api, expect };

/**
 * Launch options for tests that show notifications. On macOS Chromium hands notifications to the
 * system, which treats the same origin and tag from parallel workers' browsers as one notification
 * and closes the others. Chromium's own notification list keeps each browser's apart.
 */
export const ownNotifications = { args: ["--disable-features=NativeNotifications,SystemNotifications"] };

/** The Convex token of the browser's session, from the e2e sign-in or from Clerk. */
export async function sessionToken(page: Page): Promise<string> {
  const cookie = (await page.context().cookies(page.url())).find((c) => c.name === E2E_TOKEN_COOKIE);
  return cookie?.value ?? (await page.evaluate(() => (window as unknown as { Clerk: { session: { getToken(): Promise<string> } } }).Clerk.session.getToken()));
}

/**
 * Grants `user` the admin role and returns their Tidex user id.
 *
 * Only the superadmin (SUPERADMIN_USER_ID in backend/convex/admin.ts) can grant the admin role.
 * e2e/backend.ts seeds that user on the throwaway backend. On the shared dev backend a test
 * borrows a short Backend API session of its dev Clerk user. Either way the test makes one call
 * as the superadmin, setAdmin on a throwaway user, which leaves one audit row.
 */
export async function makeAdmin(accounts: Accounts, user: TestUser) {
  const id = await accounts.seed(user, async (_convex, tidexId) => tidexId);
  const result = await asUser(SUPERADMIN_CLERK_ID, (convex) => convex.mutation(api.admin.setAdmin, { target_user_id: id, grant: true }));
  expect(result.success, JSON.stringify(result)).toBe(true);
  return id;
}

/** The ISO 8601 week number of a YYYY-MM-DD date: week 1 holds the year's first Thursday. */
export function isoWeek(date: string): number {
  const thursday = new Date(`${date}T00:00:00Z`);
  thursday.setUTCDate(thursday.getUTCDate() + 3 - ((thursday.getUTCDay() + 6) % 7));
  return Math.floor((thursday.getTime() - Date.UTC(thursday.getUTCFullYear(), 0, 1)) / (7 * 86_400_000)) + 1;
}

const SCREENSHOTS = fileURLToPath(new URL("./screenshots", import.meta.url));

const SHOTS_ON = process.env.E2E_SHOTS === "1";

/** Waits for an animation to finish before a screenshot; a no-op unless E2E_SHOTS=1. */
export async function settleForShot(page: Page, ms: number) {
  if (SHOTS_ON) await page.waitForTimeout(ms);
}

/** Saves e2e/screenshots/<feature>/<name>-<project>.png (gitignored) for review. Runs only with E2E_SHOTS=1. */
export async function shot(page: Page, feature: string, name: string) {
  if (!SHOTS_ON) return;
  const file = `${SCREENSHOTS}/${feature}/${name}-${test.info().project.name}.png`;
  mkdirSync(dirname(file), { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: file, fullPage: true, animations: "disabled", caret: "hide" });
}

/** Waits until a sheet or popup has stopped moving, so a click lands where it is drawn. Returns it. */
export async function settled(locator: Locator): Promise<Locator> {
  await expect(locator).toBeVisible();
  let previous = "";
  await expect
    .poll(
      async () => {
        const box = JSON.stringify(await locator.boundingBox());
        const still = box === previous;
        previous = box;
        return still;
      },
      { intervals: [200], timeout: 10_000 },
    )
    .toBe(true);
  return locator;
}

/**
 * Waits for the animations inside a sheet or dialog. Scroll-driven and looping ones never finish,
 * and cancelled ones are expected when a sheet resizes.
 */
export async function animationsDone(locator: Locator) {
  await expect(locator).toBeVisible();
  await locator.evaluate((el) =>
    Promise.race([
      Promise.allSettled(
        el
          .getAnimations({ subtree: true })
          .filter((a) => a.timeline === document.timeline && a.effect?.getTiming().iterations !== Infinity)
          .map((a) => a.finished),
      ),
      new Promise((done) => setTimeout(done, 1500)),
    ]),
  );
}

/** A second browser with the same viewport, touch and locale as the test's project. */
export async function secondPage(browser: Browser, options: BrowserContextOptions = {}) {
  const { viewport, hasTouch, isMobile, deviceScaleFactor, userAgent, locale, colorScheme, baseURL } = base.info().project.use;
  const context = await browser.newContext({ viewport, hasTouch, isMobile, deviceScaleFactor, userAgent, locale, colorScheme, baseURL, ...options });
  return { context, page: await context.newPage() };
}

type ServerRow = Record<string, unknown> & { id: string; deleted_at?: string | null };

/** The live rows the server holds for the account. */
export async function serverRows(accounts: Accounts, user: TestUser) {
  return await accounts.seed(user, async (convex) => {
    const args = { payroll_revision: PAYROLL };
    const [jobs, snapshots, shifts, settings, current] = await Promise.all([
      convex.query(api.jobs.list, args) as Promise<ServerRow[]>,
      convex.query(api.wageSnapshots.list, args) as Promise<ServerRow[]>,
      convex.query(api.userShifts.list, args) as Promise<ServerRow[]>,
      convex.query(api.userSettings.mine, {}) as Promise<ServerRow | null>,
      convex.query(api.users.current, {}) as Promise<{ finished_onboarding: boolean } | null>,
    ]);
    const live = (list: ServerRow[]) => list.filter((r) => r.deleted_at == null);
    return { jobs: live(jobs), snapshots: live(snapshots), shifts: live(shifts), settings, finished: current?.finished_onboarding ?? false };
  });
}

/** "3,200" in any grouping the app's locale uses. */
export const amount = (value: number) => new RegExp(String(value).replace(/\B(?=(\d{3})+(?!\d))/g, "[,.\\s\\u00a0\\u202f]?"));
