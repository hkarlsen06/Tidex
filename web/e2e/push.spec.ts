import { expect, test } from "./fixtures";

// The full Chromium build: the default headless shell denies notifications.
test.use({ channel: "chromium", permissions: ["notifications"] });

test("a push shows a notification, and clicking one opens its route in the open tab", async ({ page, accounts, context }, info) => {
  test.skip(info.project.name !== "desktop", "The worker doesn't depend on the viewport, and each run creates a Clerk user.");
  const user = await accounts.create();
  await accounts.signIn(page, user);
  await page.goto("/");

  // The app registers public/sw.js at startup, under the production CSP.
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  expect(scope).toBe(new URL("/", page.url()).href);

  // A push service would deliver this, decrypted, to the worker.
  const cdp = await context.newCDPSession(page);
  const registrations: { registrationId: string; scopeURL: string }[] = [];
  cdp.on("ServiceWorker.workerRegistrationUpdated", (e) => registrations.push(...e.registrations));
  await cdp.send("ServiceWorker.enable");
  await expect.poll(() => registrations.some((r) => r.scopeURL === scope)).toBe(true);
  const registrationId = registrations.find((r) => r.scopeURL === scope)!.registrationId;
  const deliver = (message: object) =>
    cdp.send("ServiceWorker.deliverPushMessage", { origin: new URL(scope).origin, registrationId, data: JSON.stringify(message) });
  await deliver({ title: "Ada", body: "Hi!", tag: "thread-message:t1", url: "/friends/chat/t1" });
  await deliver({ title: "Offsite", body: "", tag: "offsite", url: "https://example.com/x" });

  const shown = () =>
    page.evaluate(async () =>
      (await (await navigator.serviceWorker.ready).getNotifications())
        .map((n) => ({ title: n.title, body: n.body, tag: n.tag, url: n.data.url }))
        .sort((a, b) => a.tag.localeCompare(b.tag)),
    );
  await expect.poll(shown).toEqual([
    { title: "Offsite", body: "", tag: "offsite", url: "/" },
    { title: "Ada", body: "Hi!", tag: "thread-message:t1", url: "/friends/chat/t1" },
  ]);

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
  // A reminder the user dismissed stays dismissed.
  const reminder = { title: "10 minutes until next shift", body: "Today at 12:14-20:00", tag: "shift-reminder:s1:10", url: "/schedule" };
  await page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).forEach((n) => n.close()));
  await deliver({ ...reminder, id: "shift:s1:2026-12-10:10:1796382240000" });
  await expect.poll(shown).toEqual([reminder]);
  await page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).forEach((n) => n.close()));
  await deliver({ ...reminder, id: "shift:s1:2026-12-10:10:1796382240000" });
  // Another reminder after the repeat, so the repeat has been handled once this one shows.
  const next = { title: "Dentist", body: "Today at 13:00", tag: "event-reminder:e1:30", url: "/schedule" };
  await deliver({ ...next, id: "event:e1:2026-12-10:30:1796383800000" });
  await expect.poll(shown).toContainEqual(next);
  expect(await shown()).toEqual([next]);
});
