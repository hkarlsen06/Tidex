import { deflateSync } from "node:zlib";
import type { Browser, Locator, Page } from "@playwright/test";
import { api, expect, shot, type TestUser, test } from "./fixtures";

// Two people who share shifts with each other, as the iOS invite flow leaves them
// (sharing:shareBack both ways), chatting in two browsers.

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (bytes: Buffer) => {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/** A width x height PNG with a colour gradient, so the chat has a real photo-like image to send. */
function png(width: number, height: number, hue: number): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0;
    for (let x = 0; x < width; x++) {
      const i = y * (width * 3 + 1) + 1 + x * 3;
      raw[i] = (x * 255) / width;
      raw[i + 1] = (y * 255) / height;
      raw[i + 2] = hue;
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const nav = (page: Page) => page.getByRole("navigation", { name: "Main" }).locator("visible=true");
const friendsTab = (page: Page) => nav(page).getByRole("link", { name: /^Friends/ });
const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });
const row = (page: Page, text: string) => page.locator("[data-message-key]").filter({ hasText: text });

async function send(page: Page, text: string) {
  await composer(page).fill(text);
  await page.getByRole("button", { name: "Send message" }).click();
}

const isCoarse = (page: Page) => page.evaluate(() => matchMedia("(pointer: coarse)").matches);

/** The message menu: right-click with a mouse, a long press (contextmenu) on touch screens. */
async function openMenu(page: Page, bubble: Locator) {
  if (await isCoarse(page)) {
    await bubble.dispatchEvent("contextmenu");
    // A click while the bottom sheet still slides in scrolls it, which the sheet takes as a swipe away.
    await expect(page.getByRole("dialog")).toBeInViewport({ ratio: 1 });
  } else {
    await bubble.click({ button: "right" });
  }
}
async function menuAction(page: Page, name: string) {
  const role = (await isCoarse(page)) ? "button" : "menuitem";
  await page.getByRole(role, { name, exact: true }).click();
}

type Pair = { a: TestUser; b: TestUser; aId: string; bId: string; threadId: string };

async function friendsWithThread(accounts: {
  create(): Promise<TestUser>;
  seed<T>(user: TestUser, run: (convex: import("convex/browser").ConvexHttpClient, id: string) => Promise<T>): Promise<T>;
}): Promise<Pair> {
  const [a, b] = await Promise.all([accounts.create(), accounts.create()]);
  // Both sessions open at once, so the pair costs two Clerk sessions.
  const { aId, bId, threadId } = await accounts.seed(a, (convexA, aId) =>
    accounts.seed(b, async (convexB, bId) => {
      await convexB.mutation(api.sharing.shareBack, { recipient_id: aId, show_earnings: false });
      await convexA.mutation(api.sharing.shareBack, { recipient_id: bId, show_earnings: false });
      const thread = (await convexA.mutation(api.threads.getOrCreateDirect, { other_user_id: bId })) as { thread_id: string };
      return { aId, bId, threadId: thread.thread_id };
    }),
  );
  return { a, b, aId, bId, threadId };
}

/** A second browser with the same viewport, touch and locale as the test's project. */
async function secondPage(browser: Browser) {
  const { viewport, hasTouch, isMobile, deviceScaleFactor, userAgent, locale, colorScheme, baseURL } = test.info().project.use;
  const context = await browser.newContext({ viewport, hasTouch, isMobile, deviceScaleFactor, userAgent, locale, colorScheme, baseURL });
  return { context, page: await context.newPage() };
}

test("two friends chat: send, unread badge, typing, react, edit, delete", async ({ page, browser, accounts }) => {
  const pair = await friendsWithThread(accounts);
  const other = await secondPage(browser);
  const pageB = other.page;
  try {
    await accounts.signIn(page, pair.a);
    await accounts.signIn(pageB, pair.b);
    await pageB.goto("/");
    await expect(friendsTab(pageB)).toBeVisible();
    await expect(friendsTab(pageB)).not.toContainText(/\d/);

    // A writes; B, elsewhere in the app, gets the toast and a badge on Friends.
    await page.goto(`/friends/chat/${pair.threadId}`);
    await expect(page.getByRole("heading", { name: "No messages yet" })).toBeVisible();
    await send(page, "Hei fra A");
    await expect(row(page, "Hei fra A")).toContainText("Sent");
    await expect(friendsTab(pageB)).toContainText("1");
    const toast = pageB.getByTestId("chat-toast");
    await expect(toast).toContainText("Hei fra A");

    // Opening the chat from the toast reads the message, and the badge clears.
    await toast.getByRole("button").first().click();
    await expect(pageB).toHaveURL(new RegExp(`/friends/chat/${pair.threadId}$`));
    await expect(row(pageB, "Hei fra A")).toBeVisible();
    await expect(friendsTab(pageB)).not.toContainText(/\d/);
    await expect(row(page, "Hei fra A")).toContainText("Read");

    // B typing shows the dots to A, and they go when B clears the field.
    await composer(pageB).fill("Skriver");
    await expect(page.getByTestId("typing-indicator")).toBeVisible();
    await composer(pageB).fill("");
    await expect(page.getByTestId("typing-indicator")).toBeHidden({ timeout: 10_000 });

    // B reacts to A's message; A sees the heart on it.
    await openMenu(pageB, pageB.getByTestId("chat-scroller").getByText("Hei fra A", { exact: true }));
    await pageB.getByLabel("React with ❤️").click();
    await expect(row(page, "Hei fra A").getByTestId("reaction")).toHaveText("❤️");

    // A edits it; B sees the new text marked Edited.
    await openMenu(page, page.getByTestId("chat-scroller").getByText("Hei fra A", { exact: true }));
    await menuAction(page, "Edit");
    await expect(page.getByText("Editing message")).toBeVisible();
    await composer(page).fill("Hei fra A, endret");
    await page.getByRole("button", { name: "Save edit" }).click();
    await expect(row(pageB, "Hei fra A, endret")).toContainText("Edited");

    // B answers; then A deletes the edited message for both.
    await send(pageB, "Svar fra B");
    await expect(row(page, "Svar fra B")).toBeVisible();
    await openMenu(page, page.getByTestId("chat-scroller").getByText("Hei fra A, endret", { exact: true }));
    await menuAction(page, "Delete for everyone");
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete for everyone" }).click();
    await expect(row(page, "Hei fra A, endret")).toHaveCount(0);
    await expect(row(pageB, "Hei fra A, endret")).toHaveCount(0);
    await expect(row(pageB, "Svar fra B")).toBeVisible();

    // A tidex:// link opens that screen here, as it does in the app.
    await send(pageB, "Legg den inn: tidex://add?date=2026-12-10");
    await row(page, "Legg den inn").getByRole("link", { name: "tidex://add?date=2026-12-10" }).click();
    await expect(page).toHaveURL(/\/add\?date=2026-12-10$/);
  } finally {
    await other.context.close();
  }
});

test("an image sent from one browser renders in the other, and opens full screen", async ({ page, browser, accounts }) => {
  const pair = await friendsWithThread(accounts);
  const other = await secondPage(browser);
  const pageB = other.page;
  try {
    await accounts.signIn(page, pair.a);
    await accounts.signIn(pageB, pair.b);
    await page.goto(`/friends/chat/${pair.threadId}`);
    await pageB.goto(`/friends/chat/${pair.threadId}`);
    await expect(composer(pageB)).toBeVisible();

    await page.getByTestId("chat-image-input").setInputFiles([
      { name: "wide.png", mimeType: "image/png", buffer: png(2400, 1600, 180) },
      { name: "tall.png", mimeType: "image/png", buffer: png(900, 1400, 60) },
    ]);
    await expect(page.getByRole("button", { name: "Remove attachment" })).toHaveCount(2);
    await composer(page).fill("Bilder fra vakta");
    await page.getByRole("button", { name: "Send message" }).click();

    const images = row(pageB, "Bilder fra vakta").locator("img");
    await expect(images).toHaveCount(2);
    for (const img of await images.all()) {
      await expect(img).toHaveJSProperty("complete", true);
      expect(await img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
    }
    // Re-encoded like iOS: JPEG, long side at most 1568 px.
    expect(await images.first().evaluate((el: HTMLImageElement) => Math.max(el.naturalWidth, el.naturalHeight))).toBe(1568);
    // B has the thread open, so the photo counts as read.
    await expect(friendsTab(pageB)).not.toContainText(/\d/);

    await send(pageB, "Fine bilder!");
    await expect(row(page, "Fine bilder!")).toBeVisible();
    await shot(pageB, "chat", "thread-with-images");

    await row(pageB, "Bilder fra vakta").getByRole("button", { name: /^Photo from/ }).first().click();
    const gallery = pageB.getByRole("dialog", { name: "Photo" });
    await expect(gallery).toBeVisible();
    await expect(gallery.getByText("1 / 2")).toBeVisible();
    await pageB.keyboard.press("ArrowRight");
    await expect(gallery.getByText("2 / 2")).toBeVisible();
    await expect(gallery.locator("img")).toHaveCount(1);
    await expect(gallery.locator("img")).toHaveCSS("opacity", "1");
    await shot(pageB, "chat", "gallery");

    // Double click zooms to 2x, a drag pans, a second double click resets; the swipe-down close waits for 1x.
    const zoomBox = gallery.locator("[data-zoom]");
    const box = (await zoomBox.boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await pageB.mouse.dblclick(cx, cy);
    await expect(zoomBox).toHaveAttribute("data-zoom", "2");
    await pageB.mouse.move(cx, cy);
    await pageB.mouse.down();
    await pageB.mouse.move(cx, cy + 200, { steps: 5 });
    await pageB.mouse.up();
    await expect(gallery).toBeVisible();
    await expect(zoomBox).toHaveCSS("transform", /matrix\(2, 0, 0, 2, 0, \d+/);
    await pageB.keyboard.down("Control");
    await pageB.mouse.wheel(0, 300);
    await pageB.keyboard.up("Control");
    await expect(zoomBox).toHaveAttribute("data-zoom", "1");
    await pageB.mouse.dblclick(cx, cy);
    await expect(zoomBox).toHaveAttribute("data-zoom", "2");
    await pageB.mouse.dblclick(cx, cy);
    await expect(zoomBox).toHaveAttribute("data-zoom", "1");
    await pageB.keyboard.press("Escape");
    await expect(gallery).toBeHidden();

    await pageB.goto("/friends/chat");
    await expect(pageB.getByRole("list", { name: "Messages" })).toContainText("Fine bilder!");
    await shot(pageB, "chat", "inbox");
  } finally {
    await other.context.close();
  }
});
