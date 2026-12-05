import { randomUUID } from "node:crypto";
import { setupClerkTestingToken } from "@clerk/testing/playwright";
import type { Page } from "@playwright/test";
import { api, expect, test } from "./fixtures";

const PAYROLL_REVISION = "2026-11";
const ZONE = "Europe/Oslo";

/** The app registers public/share-sw.js at startup; the share's POST needs it running. */
async function shareWorkerReady(page: Page) {
  await expect
    .poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).find((r) => r.scope.endsWith("/share-target"))?.active?.state))
    .toBe("activated");
}

/** What another app does when the person picks Tidex in its share sheet: a multipart POST of one image. */
async function shareImageFromAnotherApp(page: Page, width = 64) {
  await shareWorkerReady(page);
  await page.evaluate(async (width) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = 48;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#3B82F6";
    context.fillRect(0, 0, 64, 48);
    const png = await new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob!), "image/png"));
    const input = document.createElement("input");
    input.type = "file";
    input.name = "image";
    const files = new DataTransfer();
    files.items.add(new File([png], "shared.png", { type: "image/png" }));
    input.files = files.files;
    const form = Object.assign(document.createElement("form"), { method: "POST", action: "/share-target", enctype: "multipart/form-data" });
    form.append(input);
    document.body.append(form);
    form.submit();
  }, width);
}

test("a photo shared from another app goes to the chosen friend, also from a signed-out browser", { tag: "@clerk" }, async ({ page, accounts }, info) => {
  test.skip(!info.project.name.startsWith("desktop"), "The worker and the screen don't depend on the viewport, and each run creates Clerk users.");
  const [ada, bea, cy] = await Promise.all([accounts.create({ firstName: "Ada" }), accounts.create({ firstName: "Bea" }), accounts.create({ firstName: "Cy" })]);
  const { aId } = await accounts.seed(ada, (convexA, aId) =>
    accounts.seed(bea, async (convexB, bId) => {
      await convexB.mutation(api.sharing.shareBack, { recipient_id: aId, show_earnings: false });
      await convexA.mutation(api.sharing.shareBack, { recipient_id: bId, show_earnings: false });
      return { aId };
    }),
  );
  // Cy works tomorrow and shares that with Ada; Bea has no shifts.
  await accounts.seed(cy, async (convex, id) => {
    const base = { expected_user_id: id, payroll_revision: PAYROLL_REVISION };
    const today = new Date().toLocaleDateString("en-CA", { timeZone: ZONE });
    const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    const jobId = randomUUID();
    await convex.mutation(api.scheduleTimeZone.setMine, { time_zone: ZONE, expected_user_id: id });
    await convex.mutation(api.jobs.insert, { ...base, row: { id: jobId, name: "Harbor Café", is_default: true, sort_order: 0, currency: "kr" } });
    await convex.mutation(api.userShifts.insert, { ...base, row: { id: randomUUID(), job_id: jobId, shift_date: tomorrow, start_time: "09:00", end_time: "17:00" } });
    await convex.mutation(api.sharing.shareBack, { recipient_id: aId, show_earnings: false });
  });

  // The share has its own worker, so page loads under public/sw.js don't wait for a worker to start.
  await page.goto("/sign-in");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await shareWorkerReady(page);
  await page.reload();
  const load = await page.evaluate(() => ({
    controlled: navigator.serviceWorker.controller !== null,
    throughWorker: [...performance.getEntriesByType("navigation"), ...performance.getEntriesByType("resource")].filter((e) => (e as PerformanceResourceTiming).workerStart > 0).length,
  }));
  expect(load).toEqual({ controlled: true, throughWorker: 0 });

  // Signed out: the worker keeps the image and the browser lands on Log in. The page starts on Log in,
  // so wait for the worker's redirect first.
  await shareImageFromAnotherApp(page);
  await page.waitForURL(/\/share\?id=/, { waitUntil: "commit" });
  await expect(page).toHaveURL(/\/sign-in$/);
  await accounts.signIn(page, ada);
  await expect(page).toHaveURL(/\/share$/);
  await expect(page.getByRole("img", { name: "Image to send" })).toBeVisible();

  // No chats yet, so the friend with a shift comes first (ShareRecipientFeedOrdering).
  const friends = page.getByRole("list", { name: "Send with Tidex" }).getByRole("button");
  await expect(friends).toHaveText([/Cy/, /Bea/]);

  const send = page.getByRole("button", { name: "Send", exact: true });
  await expect(send).toBeDisabled();
  await page.getByRole("button", { name: /Bea/ }).click();
  await page.getByRole("textbox", { name: "Add a message" }).fill("Look at this");
  await send.click();
  await expect(page).toHaveURL(/\/friends\/chat\//);
  await expect(page.getByTestId("chat-scroller").getByText("Look at this")).toBeVisible();

  const threadId = new URL(page.url()).pathname.split("/").pop()!;
  const received = await accounts.seed(bea, async (convexB) => {
    const { messages } = (await convexB.query(api.messages.list, { thread_id: threadId })) as { messages: { sender_user_id: string; body: string | null; attachments: { mime_type: string }[] }[] };
    return messages.filter((m) => m.sender_user_id === aId).map((m) => ({ body: m.body, images: m.attachments.length }));
  });
  expect(received).toEqual([{ body: "Look at this", images: 1 }]);

  // The image is gone once sent, so opening the screen again has nothing to send.
  await page.goto("/share");
  await expect(page.getByText("Only image sharing is supported right now.")).toBeVisible();

  // Signed in: the next share opens the screen at once, and the friend Ada now talks to comes first.
  await shareImageFromAnotherApp(page);
  await expect(page).toHaveURL(/\/share$/);
  await expect(friends).toHaveText([/Bea/, /Cy/]);

  // Logging out without sending drops the image, so the next account on this browser never sees it.
  await page.goto("/settings/profile");
  await page.getByRole("button", { name: "Log out", exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await accounts.signIn(page, bea);
  await page.goto("/share");
  await expect(page.getByText("Only image sharing is supported right now.")).toBeVisible();
});

test("a shared photo stays with the tab it was shared in and the account signed in there", async ({ context, page, accounts }, info) => {
  test.skip(info.project.name !== "desktop", "The worker and the screen don't depend on the viewport, and each run creates a Clerk user.");
  const bea = await accounts.create({ firstName: "Bea" });
  const photoWidth = (tab: Page) => tab.getByRole("img", { name: "Image to send" }).evaluate((img: HTMLImageElement) => img.naturalWidth);
  const nothingShared = (tab: Page) => expect(tab.getByText("Only image sharing is supported right now.")).toBeVisible();

  // Someone shares a photo on a shared computer while signed out, and leaves without logging in.
  await page.goto("/sign-in");
  await shareImageFromAnotherApp(page);
  await expect(page).toHaveURL(/\/sign-in$/);
  const [abandoned] = await page.evaluate(async () => (await (await caches.open("tidex-shared-image")).keys()).map((r) => new URL(r.url).pathname));
  expect(abandoned).toBeDefined();
  await page.close();

  // The next person logs in in a new tab. Neither /share nor the share's address from the browser's history shows the photo.
  const next = await context.newPage();
  await accounts.signIn(next, bea);
  await next.goto("/share");
  await nothingShared(next);
  await next.goto(`/share?id=${abandoned!.split("/").pop()}`);
  await nothingShared(next);

  // Shares in two tabs keep their own photos, and cancelling one leaves the other.
  await shareImageFromAnotherApp(next, 64);
  await expect.poll(() => photoWidth(next)).toBe(64);
  const other = await context.newPage();
  await setupClerkTestingToken({ page: other });
  await other.goto("/");
  await shareImageFromAnotherApp(other, 32);
  await expect.poll(() => photoWidth(other)).toBe(32);
  await next.reload();
  await expect.poll(() => photoWidth(next)).toBe(64);
  await other.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(other).not.toHaveURL(/\/share/);
  await next.reload();
  await expect.poll(() => photoWidth(next)).toBe(64);
});
