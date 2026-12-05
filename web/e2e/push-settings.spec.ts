import { setupClerkTestingToken } from "@clerk/testing/playwright";
import type { Page } from "@playwright/test";
import { api, clerkApi, expect, ownNotifications, shot, test } from "./fixtures";

// Needs PushSettingsSection mounted on the Notifications screen.
//
// No Playwright browser can reach a real push service (Chromium builds have no FCM keys),
// so the browser's PushManager is replaced with one that hands out an FCM-shaped
// subscription with real keys. Everything after that is real: the hook, the dev
// deployment's webPush functions and the schedule time zone.

const PAYROLL_REVISION = "2026-11";

test.use({ channel: "chromium", permissions: ["notifications"], timezoneId: "Europe/Oslo", launchOptions: ownNotifications });

async function fakePushService(page: Page) {
  await page.addInitScript(() => {
    // A cookie, because the browser's own subscription survives the app clearing localStorage.
    const KEY = "e2e.pushSubscription";
    const read = () => document.cookie.split("; ").find((c) => c.startsWith(`${KEY}=`))?.slice(KEY.length + 1) ?? null;
    const write = (value: string | null) =>
      (document.cookie = value === null ? `${KEY}=; path=/; max-age=0` : `${KEY}=${value}; path=/; max-age=86400`);
    type State = { endpoint: string; p256dh: string; auth: string; appKey: number[] };
    const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const make = (s: State) =>
      ({
        endpoint: s.endpoint,
        options: { userVisibleOnly: true, applicationServerKey: new Uint8Array(s.appKey).buffer },
        toJSON: () => ({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }),
        unsubscribe: async () => {
          // A real unsubscribe waits on the push service.
          await new Promise((done) => setTimeout(done, 500));
          if (document.cookie.includes("e2e.pushServiceDown=")) throw new DOMException("The push service can't be reached.", "AbortError");
          write(null);
          (window as { e2eUnsubscribed?: number }).e2eUnsubscribed = ((window as { e2eUnsubscribed?: number }).e2eUnsubscribed ?? 0) + 1;
          return true;
        },
      }) as unknown as PushSubscription;
    PushManager.prototype.getSubscription = async function () {
      const raw = read();
      return raw === null ? null : make(JSON.parse(decodeURIComponent(raw)) as State);
    };
    PushManager.prototype.subscribe = async function (options?: PushSubscriptionOptionsInit) {
      const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
      const s: State = {
        endpoint: `https://fcm.googleapis.com/fcm/send/e2e-${crypto.randomUUID()}`,
        p256dh: b64url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))),
        auth: b64url(crypto.getRandomValues(new Uint8Array(16))),
        appKey: [...new Uint8Array(options!.applicationServerKey as ArrayBuffer)],
      };
      write(encodeURIComponent(JSON.stringify(s)));
      return make(s);
    };
  });
}

const toggle = (page: Page) => page.getByRole("switch", { name: /This browser/ });
/** The whole row toggles the switch. */
const row = (page: Page) => page.locator("label", { hasText: "This browser" });
const unsubscribed = (page: Page) => page.evaluate(() => (window as { e2eUnsubscribed?: number }).e2eUnsubscribed ?? 0);
const hasSubscription = (page: Page) => page.evaluate(() => document.cookie.includes("e2e.pushSubscription="));

type ClerkWindow = { Clerk: { session: { id: string; getToken(options: { skipCache: boolean }): Promise<string | null> } } };
const sessionIdOf = (page: Page) => page.evaluate(() => (window as unknown as ClerkWindow).Clerk.session.id);

test("turn on push in this browser, keep it after a reload, then turn it off", async ({ page, accounts }) => {
  const user = await accounts.create();
  await fakePushService(page);
  await accounts.signIn(page, user);
  await page.goto("/settings/notifications");

  await expect(toggle(page)).not.toBeChecked();
  await expect(page.getByText("Reminders and messages from friends show up in this browser")).toBeVisible();
  await shot(page, "push", "off");

  await row(page).click();
  await expect(toggle(page)).toBeChecked();
  const saved = await accounts.seed(user, (convex) => convex.query(api.webPush.mine, {}));
  expect(saved.map((s: { endpoint: string }) => new URL(s.endpoint).host)).toEqual(["fcm.googleapis.com"]);
  // Reminders are timed in the schedule zone, which the browser fills in once push is on.
  await expect.poll(() => accounts.seed(user, (convex) => convex.query(api.scheduleTimeZone.mine, {}))).toBe("Europe/Oslo");
  await shot(page, "push", "on");

  await page.reload();
  await expect(toggle(page)).toBeChecked();

  await row(page).click();
  await expect(toggle(page)).not.toBeChecked();
  await expect.poll(() => accounts.seed(user, (convex) => convex.query(api.webPush.mine, {}))).toEqual([]);
  // Nothing else in the open app saves the dead subscription back.
  await page.reload();
  await expect(toggle(page)).not.toBeChecked();
  expect(await accounts.seed(user, (convex) => convex.query(api.webPush.mine, {}))).toEqual([]);
});

test("a session ended from elsewhere drops this browser's push and the next account starts clean", { tag: "@clerk" }, async ({ page, accounts }) => {
  const first = await accounts.create();
  const second = await accounts.create({ firstName: "Bea" });
  await fakePushService(page);
  await accounts.signIn(page, first);
  await page.goto("/settings/notifications");
  await row(page).click();
  await expect(toggle(page)).toBeChecked();
  await page.evaluate(() => localStorage.setItem("tidex.theme", "dark"));

  // "Log out everywhere" on another device; the tab learns it on its next token refresh.
  await clerkApi("POST", `/sessions/${await sessionIdOf(page)}/revoke`);
  await page.evaluate(() => (window as unknown as ClerkWindow).Clerk.session.getToken({ skipCache: true }).catch(() => null));
  await expect(page.getByRole("heading", { level: 1, name: "Log in" })).toBeVisible();

  // The app can't ask the server without a session. Clerk's webhook removes the row, or the push service's 410 on the next send.
  await expect.poll(() => unsubscribed(page)).toBe(1);
  expect(await hasSubscription(page)).toBe(false);
  expect(await page.evaluate(() => localStorage.getItem("tidex.theme"))).toBeNull();

  await accounts.signIn(page, second);
  await page.goto("/settings/notifications");
  await expect(toggle(page)).not.toBeChecked();
  expect(await accounts.seed(second, (convex) => convex.query(api.webPush.mine, {}))).toEqual([]);
});

test("a session that ended while no tab was open is cleaned up on the next load", { tag: "@clerk" }, async ({ context, page, accounts }, info) => {
  test.skip(!info.project.name.startsWith("desktop"), "The cleanup doesn't depend on width, and each run creates two Clerk users.");
  const first = await accounts.create({ onboarded: false });
  const second = await accounts.create({ firstName: "Bea", onboarded: false });
  await fakePushService(page);
  await accounts.signIn(page, first);

  // A starts setting up on a shared computer that has notifications on, and closes the tab.
  await page.goto("/");
  await page.getByRole("button", { name: "Calculate my pay" }).click();
  await page.getByRole("textbox", { name: "Job name" }).fill("Rema 1000 Grünerløkka");
  await page.getByTestId("onboarding.jobBasics.continue").click();
  await expect(page.getByTestId("onboarding.wage.continue")).toBeVisible();
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: new Uint8Array(65) });
    localStorage.setItem("tidex.theme", "dark");
  });
  const sessionId = await sessionIdOf(page);
  await page.close();

  // "Log out everywhere" on A's phone.
  await clerkApi("POST", `/sessions/${sessionId}/revoke`);

  const next = await context.newPage();
  await setupClerkTestingToken({ page: next });
  await fakePushService(next);
  await next.goto("/sign-in");
  await expect(next.getByRole("heading", { level: 1, name: "Log in" })).toBeVisible();
  await expect.poll(() => unsubscribed(next)).toBe(1);
  expect(await hasSubscription(next)).toBe(false);
  expect(await next.evaluate(() => localStorage.getItem("tidex.theme"))).toBeNull();

  // B starts their own setup on that computer, not A's.
  await accounts.signIn(next, second);
  await next.goto("/");
  await expect(next.getByRole("heading", { level: 1, name: "What do you want first?" })).toBeVisible();
});

test("an account change ends the last account's push and closes its notifications, and so does logging out", async ({ page, accounts }, info) => {
  test.skip(info.project.name !== "desktop", "The cleanup doesn't depend on width, and each run creates a Clerk user.");
  const user = await accounts.create({ firstName: "Bea" });
  await fakePushService(page);
  const notify = (title: string) =>
    page.evaluate(async (title) => (await navigator.serviceWorker.ready).showNotification(title, { tag: title, data: { url: "/friends" } }), title);
  const shown = () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => n.title));
  await accounts.signIn(page, user);
  await page.goto("/settings/notifications");
  await expect(toggle(page)).not.toBeChecked();

  // The browser goes from one account straight to the next, as a tab that missed the sign-out sees it:
  // this browser still holds the last account's state, its subscription and a notification it got.
  await page.evaluate(async () => {
    await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: new Uint8Array(65) });
    localStorage.setItem("tidex.signedInUser", "user_previous");
  });
  await notify("Ada");
  await expect.poll(shown).toEqual(["Ada"]);
  await page.reload();
  await expect.poll(shown).toEqual([]);
  await expect.poll(() => unsubscribed(page)).toBe(1);
  expect(await hasSubscription(page)).toBe(false);
  await row(page).click();
  await expect(toggle(page)).toBeChecked();

  // Logging out leaves nothing of this account's in the notification tray either.
  await notify("Cy");
  await expect.poll(shown).toEqual(["Cy"]);
  await page.goto("/settings/profile");
  await page.getByRole("button", { name: "Log out", exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect.poll(shown).toEqual([]);
  expect(await hasSubscription(page)).toBe(false);

  // A push service that refuses the unsubscribe leaves the subscription, but not the notifications.
  await page.evaluate(async () => {
    await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: new Uint8Array(65) });
    document.cookie = "e2e.pushServiceDown=1; path=/";
  });
  await notify("Dee");
  await expect.poll(shown).toEqual(["Dee"]);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Log in" })).toBeVisible();
  await expect.poll(shown).toEqual([]);
  expect(await hasSubscription(page)).toBe(true);
});

test("blocked notifications explain where to allow them", async ({ page, accounts }, info) => {
  test.skip(info.project.name !== "desktop", "One viewport is enough for this state, and each run creates a Clerk user.");
  const user = await accounts.create();
  await page.addInitScript(() => Object.defineProperty(Notification, "permission", { get: () => "denied" }));
  await accounts.signIn(page, user);
  await page.goto("/settings/notifications");
  await expect(toggle(page)).toBeDisabled();
  await expect(page.getByText("allow them for this site in the browser's settings")).toBeVisible();
  // The shared-shift switch also decides what the server sends to the phone, so a blocked browser leaves the preferences editable.
  await expect(page.getByRole("switch", { name: "Shift Reminders" })).toBeEnabled();
  await expect(page.getByRole("switch", { name: "Shared Shifts" })).toBeEnabled();
  await shot(page, "push", "blocked");
});

test("allowing notifications in the browser's settings is noticed when the tab regains focus", async ({ page, accounts }, info) => {
  test.skip(info.project.name !== "desktop", "One viewport is enough for this state, and each run creates a Clerk user.");
  const user = await accounts.create();
  await fakePushService(page);
  await page.addInitScript(() => {
    (window as { e2ePermission?: string }).e2ePermission = "denied";
    Object.defineProperty(Notification, "permission", { get: () => (window as { e2ePermission?: string }).e2ePermission });
  });
  await accounts.signIn(page, user);
  await page.goto("/settings/notifications");
  await expect(toggle(page)).toBeDisabled();

  // The user allows the site in the browser's settings and comes back to this tab.
  await page.evaluate(() => {
    (window as { e2ePermission?: string }).e2ePermission = "default";
    window.dispatchEvent(new Event("focus"));
  });
  await expect(toggle(page)).toBeEnabled();
  await expect(page.getByText("allow them for this site in the browser's settings")).toHaveCount(0);
});

test.describe("saving an event with a reminder", () => {
  // Nobody has answered the permission prompt yet.
  test.use({ permissions: [] });

  test("asks to turn on push in this browser, as iOS asks for notification permission", async ({ page, accounts }) => {
    const user = await accounts.create();
    await fakePushService(page);
    // Headless Chromium answers "denied" until told otherwise; here nobody has been asked, and subscribing is the answer.
    await page.addInitScript(() => {
      let permission: NotificationPermission = "default";
      Object.defineProperty(Notification, "permission", { get: () => permission, configurable: true });
      const subscribe = PushManager.prototype.subscribe;
      PushManager.prototype.subscribe = async function (options) {
        permission = "granted";
        return subscribe.call(this, options);
      };
    });
    // Add shows the form only to someone with a paid job, as iOS does.
    await accounts.seed(user, async (convex, userId) => {
      const base = { expected_user_id: userId, payroll_revision: PAYROLL_REVISION };
      const job = crypto.randomUUID();
      await convex.mutation(api.jobs.insert, { ...base, row: { id: job, name: "Harbor Cafe", is_default: true } });
      await convex.mutation(api.wageSnapshots.insert, {
        ...base,
        row: { id: crypto.randomUUID(), job_id: job, hourly_wage: 200, supplements: { rules: [] }, overtime: {}, tax_enabled: false, break_enabled: false },
      });
    });
    await accounts.signIn(page, user);
    await page.goto("/add");
    expect(await page.evaluate(() => Notification.permission)).toBe("default");
    await page.getByRole("radio", { name: "Events", exact: true }).click();
    await page.getByLabel("Event", { exact: true }).fill("Dentist");
    await page.locator("[data-date]").filter({ hasText: /^\d+$/ }).last().click();
    await page.getByRole("textbox", { name: "Start" }).click();
    await page.keyboard.type("1000");
    await page.keyboard.type("1100");
    await page.getByRole("button", { name: "Add reminder" }).click();
    const picker = page.getByRole("dialog", { name: "Add Time" });
    await expect(picker).toBeVisible();
    await picker.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
    await picker.getByRole("button", { name: "Save" }).click();
    await expect(page.getByTestId("reminder-row")).toBeVisible();
    expect(await accounts.seed(user, (convex) => convex.query(api.webPush.mine, {}))).toEqual([]);

    await page.getByTestId("add-submit").click();
    await expect.poll(() => accounts.seed(user, (convex) => convex.query(api.webPush.mine, {}))).toHaveLength(1);
  });
});

test.describe("Safari on iPhone", () => {
  test.use({
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
    hasTouch: true,
  });

  test("outside the Home Screen it says to add Tidex there first", async ({ page, accounts }, info) => {
    test.skip(info.project.name !== "phone", "Only phones and tablets run Safari for iOS, and each run creates a Clerk user.");
    const user = await accounts.create();
    await accounts.signIn(page, user);
    await page.goto("/settings/notifications");
    await expect(toggle(page)).toBeDisabled();
    await expect(page.getByText("add Tidex to the Home Screen first")).toBeVisible();
    await shot(page, "push", "install-hint");
  });
});
