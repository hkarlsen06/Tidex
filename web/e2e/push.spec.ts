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
  await page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).forEach((n) => n.close()));
  await deliver({ ...reminder, id });
  await expect.poll(shown).toEqual([reminder]);
  expect(await silent()).toEqual([false]);
  await deliver({ ...reminder, id });
  await expect.poll(silent).toEqual([true]);
  expect(await shown()).toEqual([reminder]);

  // While the app is open and focused the worker hands chat pushes to it instead of showing them (Chrome allows
  // that; Safari needs a notification for every push, which sw.js shows quietly and the app closes).
  await page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).forEach((n) => n.close()));
  // The app's listeners mount a moment after the shell, so a push that arrives before that is delivered again.
  await expect(async () => {
    await deliver({ title: "Bea", body: "Reacted ❤️ to your message", tag: "thread-reaction:t9", url: "/friends/chat/t9", type: "thread_reaction" });
    await expect(page.getByTestId("chat-toast")).toContainText("Reacted ❤️ to your message", { timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  expect(await shown()).toEqual([]);
  await deliver({ title: "Bea", body: "Hello", tag: "thread-message:t9", url: "/friends/chat/t9", type: "thread_message", message_id: "m1" });
  // A reminder is not the app's to answer.
  await deliver({ ...reminder, tag: "shift-reminder:s2:10", id: "shift:s2" });
  await expect.poll(shown).toEqual([{ ...reminder, tag: "shift-reminder:s2:10" }]);
});
