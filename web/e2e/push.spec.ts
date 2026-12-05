import type { BrowserContext, Page } from "@playwright/test";
import { ConvexHttpClient } from "convex/browser";
import { CONVEX_URL } from "./env";
import { api, expect, makeAdmin, test } from "./fixtures";

// The full Chromium build: the default headless shell denies notifications.
test.use({ channel: "chromium", permissions: ["notifications"] });

/** Delivers a message to the page's worker as a push service would, decrypted. */
async function pushService(page: Page, context: BrowserContext) {
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  const cdp = await context.newCDPSession(page);
  const registrations: { registrationId: string; scopeURL: string }[] = [];
  cdp.on("ServiceWorker.workerRegistrationUpdated", (e) => registrations.push(...e.registrations));
  await cdp.send("ServiceWorker.enable");
  await expect.poll(() => registrations.some((r) => r.scopeURL === scope)).toBe(true);
  const registrationId = registrations.find((r) => r.scopeURL === scope)!.registrationId;
  const deliver = (message: object) =>
    cdp.send("ServiceWorker.deliverPushMessage", { origin: new URL(scope).origin, registrationId, data: JSON.stringify(message) });
  return { scope, deliver };
}

const shown = (page: Page) =>
  page.evaluate(async () =>
    (await (await navigator.serviceWorker.ready).getNotifications())
      .map((n) => ({ title: n.title, body: n.body, tag: n.tag, url: n.data.url }))
      .sort((a, b) => a.tag.localeCompare(b.tag)),
  );

const closeAll = (page: Page) =>
  page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).forEach((n) => n.close()));

/**
 * A push that the signed-in app on screen shows as a toast in place of the notification. The app
 * closes notifications with the tag of a push it took two seconds later, so each step uses its own thread.
 */
const reaction = (body: string, thread = "t9") => ({ title: "Bea", body, tag: `thread-reaction:${thread}`, url: `/friends/chat/${thread}`, type: "thread_reaction" });
/** The notification a push shows. */
const notice = ({ title, body, tag, url }: { title: string; body: string; tag: string; url: string }) => ({ title, body, tag, url });

type Posted = { type: string; url?: string };
type WorkerEvent = { push: object } | { click: { url: string; type: string; messageId: string }; action: string };

/**
 * Runs the worker's handler for a push or a click on a notification, waits for the work it
 * started, and returns what it posted to the tabs. The browser can't click a notification on
 * cue, and a push from the push service can't be awaited. A synthetic event can't extend its
 * own lifetime, so its `waitUntil` collects the work instead. `deliverAfterMs` holds back what
 * the worker posts, as a tab too busy to read it would.
 */
async function inWorker(context: BrowserContext, event: WorkerEvent, deliverAfterMs = 0): Promise<Posted[]> {
  const worker = context.serviceWorkers().find((w) => w.url().endsWith("/sw.js")) ?? (await context.waitForEvent("serviceworker"));
  return await worker.evaluate(async ({ event, deliverAfterMs }) => {
    type Init = { data?: string; notification?: Notification; action?: string };
    const scope = globalThis as unknown as EventTarget & {
      registration: ServiceWorkerRegistration;
      WindowClient: { prototype: { postMessage(message: Posted, transfer?: Transferable[]): void } };
      PushEvent: new (type: string, init: Init) => Event;
      NotificationEvent: new (type: string, init: Init) => Event;
    };
    const posted: Posted[] = [];
    const delivered: Promise<void>[] = [];
    const post = scope.WindowClient.prototype.postMessage;
    scope.WindowClient.prototype.postMessage = function (message, transfer) {
      posted.push(message.type === "tidex:navigate" ? { type: message.type, url: message.url } : { type: message.type });
      if (deliverAfterMs === 0) return post.call(this, message, transfer);
      delivered.push(new Promise((resolve) => setTimeout(() => resolve(post.call(this, message, transfer)), deliverAfterMs)));
    };
    try {
      let fired: Event;
      if ("push" in event) {
        fired = new scope.PushEvent("push", { data: JSON.stringify(event.push) });
      } else {
        await scope.registration.showNotification("Bea", { tag: "e2e-click", data: event.click });
        const [notification] = await scope.registration.getNotifications({ tag: "e2e-click" });
        fired = new scope.NotificationEvent("notificationclick", { notification, action: event.action });
      }
      const work: Promise<unknown>[] = [];
      Object.defineProperty(fired, "waitUntil", { value: (promise: Promise<unknown>) => work.push(promise) });
      scope.dispatchEvent(fired);
      await Promise.all(work);
      await Promise.all(delivered);
    } finally {
      scope.WindowClient.prototype.postMessage = post;
    }
    return posted;
  }, { event, deliverAfterMs });
}

test("a push shows a notification, and clicking one opens its route in the open tab", async ({ page, accounts, context }, info) => {
  test.skip(info.project.name !== "desktop", "The worker doesn't depend on the viewport, and each run creates a Clerk user.");
  const user = await accounts.create();
  await accounts.signIn(page, user);
  await page.goto("/");

  // The app registers public/sw.js at startup, under the production CSP.
  const { scope, deliver } = await pushService(page, context);
  expect(scope).toBe(new URL("/", page.url()).href);

  await deliver({ title: "Ada", body: "Hi!", tag: "thread-message:t1", url: "/friends/chat/t1" });
  await deliver({ title: "Offsite", body: "", tag: "offsite", url: "https://example.com/x" });
  await expect.poll(() => shown(page)).toEqual([
    { title: "Offsite", body: "", tag: "offsite", url: "/" },
    { title: "Ada", body: "Hi!", tag: "thread-message:t1", url: "/friends/chat/t1" },
  ]);

  // A chat message carries the sender's photo as the notification icon; anything but https falls back to the app icon.
  // Chrome loads the icon before it shows the notification, so the photo's host refuses at once instead of going out to the internet.
  await deliver({ title: "Bea", body: "Hi", tag: "photo", url: "/", icon: "https://localhost:1/bea" });
  await deliver({ title: "Cy", body: "Hi", tag: "plain", url: "/", icon: "http://example.com/cy" });
  const icons = () =>
    page.evaluate(async () =>
      Object.fromEntries((await (await navigator.serviceWorker.ready).getNotifications()).map((n) => [n.tag, new URL(n.icon, location.href).pathname])),
    );
  await expect.poll(icons).toMatchObject({ photo: "/bea", plain: "/icons/icon-192.png" });
  await page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications({ tag: "photo" })).forEach((n) => n.close()));
  await page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications({ tag: "plain" })).forEach((n) => n.close()));

  // sw.js focuses this tab and posts the route; the app navigates without a reload.
  await page.evaluate(() => {
    (window as { e2eMarker?: boolean }).e2eMarker = true;
    navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "tidex:navigate", url: "/settings/notifications" } }));
  });
  await expect(page).toHaveURL(/\/settings\/notifications$/);
  expect(await page.evaluate(() => (window as { e2eMarker?: boolean }).e2eMarker)).toBe(true);

  await page.evaluate(() =>
    navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "tidex:navigate", url: "//example.com/x" } })),
  );
  await expect(page).toHaveURL(/\/settings\/notifications$/);

  // The server sends a reminder again when it lost track of a send the push service took.
  // The copy replaces the first without sound: every push must show a notification, or the
  // browser drops the subscription or shows its own notice.
  const reminder = { title: "10 minutes until next shift", body: "Today at 12:14-20:00", tag: "shift-reminder:s1:10", url: "/schedule" };
  const id = "shift:s1:2026-12-10:10:1796382240000";
  const silent = () =>
    page.evaluate(
      async (tag) => (await (await navigator.serviceWorker.ready).getNotifications({ tag })).map((n) => n.silent === true),
      reminder.tag,
    );
  await closeAll(page);
  await deliver({ ...reminder, id });
  await expect.poll(() => shown(page)).toEqual([reminder]);
  expect(await silent()).toEqual([false]);
  await deliver({ ...reminder, id });
  await expect.poll(silent).toEqual([true]);
  expect(await shown(page)).toEqual([reminder]);

  // While the app is open and focused the worker offers it chat pushes and shows none it takes (Chrome allows
  // that; Safari needs a notification for every push, which sw.js shows quietly and the app closes).
  // The app's listeners mount a moment after the shell, so a push that arrives before that is delivered again,
  // once the notification the worker showed for it is gone.
  await expect(async () => {
    await closeAll(page);
    await deliver({ title: "Bea", body: "Reacted ❤️ to your message", tag: "thread-reaction:t9", url: "/friends/chat/t9", type: "thread_reaction" });
    await expect(page.getByTestId("chat-toast")).toContainText("Reacted ❤️ to your message", { timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  expect(await shown(page)).toEqual([]);
  await deliver({ title: "Bea", body: "Hello", tag: "thread-message:t9", url: "/friends/chat/t9", type: "thread_message", message_id: "m1" });
  // A reminder is not the app's to answer.
  await deliver({ ...reminder, tag: "shift-reminder:s2:10", id: "shift:s2" });
  await expect.poll(() => shown(page)).toEqual([{ ...reminder, tag: "shift-reminder:s2:10" }]);
  await closeAll(page);

  // The app said it took the message, so nothing shows, and Mark as read marks the chat read in this tab without moving it.
  const message = { title: "Bea", body: "Again", tag: "thread-message:t9", url: "/friends/chat/t9", type: "thread_message", message_id: "m2" };
  await inWorker(context, { push: message });
  expect(await shown(page)).toEqual([]);
  const markRead = { click: { url: "/friends/chat/t9", type: "thread_message", messageId: "m2" }, action: "mark_read" };
  expect(await inWorker(context, markRead)).toEqual([{ type: "tidex:markRead" }]);

  // A chat push the app doesn't know, such as a type a newer backend sends, still shows.
  const unknown = { title: "Bea", body: "Something new", tag: "thread-new:t6", url: "/friends/chat/t6", type: "thread_new" };
  expect(await inWorker(context, { push: unknown })).toEqual([{ type: "tidex:offerPush" }]);
  expect(await shown(page)).toEqual([notice(unknown)]);
  await closeAll(page);

  // A tab that reads the offer only after the worker stopped waiting and showed the push leaves it alone,
  // so it doesn't show twice.
  const late = reaction("Reacted 👍 to your message", "t8");
  expect(await inWorker(context, { push: late }, 1500)).toEqual([{ type: "tidex:offerPush" }]);
  expect(await shown(page)).toEqual([notice(late)]);
  await page.waitForTimeout(500);
  expect(await page.getByText(late.body).count()).toBe(0);
  await closeAll(page);

  // Offline, the inbox can't bring the message in, so the worker shows it.
  await context.setOffline(true);
  const offline = { title: "Bea", body: "Still there?", tag: "thread-message:t7", url: "/friends/chat/t7", type: "thread_message", message_id: "m3" };
  expect(await inWorker(context, { push: offline })).toEqual([{ type: "tidex:offerPush" }]);
  expect(await shown(page)).toEqual([notice(offline)]);
  await context.setOffline(false);
});

test("a tab without the signed-in app leaves pushes and Mark as read to the worker", async ({ page, context }, info) => {
  test.skip(info.project.name !== "desktop", "The worker doesn't depend on the viewport.");
  // Signed out and focused: the worker offers the push to the page, which can't show a chat toast, so the worker shows it.
  await page.goto("/sign-in");
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  const push = reaction("Reacted ❤️ to your message");
  expect(await inWorker(context, { push })).toEqual([{ type: "tidex:offerPush" }]);
  expect(await shown(page)).toEqual([notice(push)]);

  // Nothing here can mark the chat read, so the click opens the chat, which asks to sign in first.
  const opened = page.waitForURL(/\/friends\/chat\/t1$/);
  const markRead = { click: { url: "/friends/chat/t1", type: "thread_message", messageId: "m1" }, action: "mark_read" };
  expect(await inWorker(context, markRead)).toEqual([{ type: "tidex:markRead" }, { type: "tidex:navigate", url: "/friends/chat/t1" }]);
  await opened;
});

test("an admin's impersonating tab leaves the browser owner's pushes and Mark as read to the worker", async ({ page, accounts, context }, info) => {
  test.skip(info.project.name !== "desktop", "The worker doesn't depend on the viewport, and each run creates Clerk users.");
  const admin = await accounts.create();
  await makeAdmin(accounts, admin);
  const target = await accounts.create({ firstName: "Bjørn" });
  const targetId = await accounts.seed(target, async (_convex, id) => id);
  await accounts.signIn(page, admin);
  await page.goto("/");
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));

  // The admin's own app takes the push. Its listeners mount a moment after the shell, so the push is sent again until they have.
  await expect(async () => {
    await closeAll(page);
    await inWorker(context, { push: reaction("Reacted ❤️ to your message") });
    await expect(page.getByTestId("chat-toast")).toContainText("Reacted ❤️ to your message", { timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  await closeAll(page);

  const token = await page.evaluate(() => (window as unknown as { Clerk: { session: { getToken(): Promise<string> } } }).Clerk.session.getToken());
  const convex = new ConvexHttpClient(CONVEX_URL);
  convex.setAuth(token);
  const { session } = (await convex.mutation(api.impersonation.start, { target_user_id: targetId, reason: "Support case: push" })) as { session: { id: string } };
  try {
    await expect(page.getByRole("region", { name: /^Impersonating:/ })).toBeVisible();

    // The tab acts as the target now, but the browser's pushes are still the admin's, so the worker shows them.
    const push = reaction("Reacted 👍 to your message", "t8");
    expect(await inWorker(context, { push })).toEqual([{ type: "tidex:offerPush" }]);
    expect(await shown(page)).toEqual([notice(push)]);

    // Nor does the tab take the admin's Mark as read, so the click opens the chat.
    const markRead = { click: { url: "/friends/chat/t1", type: "thread_message", messageId: "m1" }, action: "mark_read" };
    expect(await inWorker(context, markRead)).toEqual([{ type: "tidex:markRead" }, { type: "tidex:navigate", url: "/friends/chat/t1" }]);
  } finally {
    await convex.mutation(api.impersonation.stop, { session_id: session.id });
  }
});
