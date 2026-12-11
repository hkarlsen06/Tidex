import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import type { Browser, Locator, Page } from "@playwright/test";
import { api, expect, shot, type TestUser, test } from "./fixtures";

const ZONE = "Europe/Oslo";
const PAYROLL = "2026-11";
test.use({ timezoneId: ZONE });

// Scroll-driven and looping animations never finish; cancelled transitions are expected when a sheet resizes.
const settled = (locator: Locator) =>
  locator.evaluate((el) =>
    Promise.allSettled(
      el
        .getAnimations({ subtree: true })
        .filter((a) => a.timeline === document.timeline && a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished),
    ),
  );
const card = (page: Page, name: string) => page.getByRole("list", { name: "Friends" }).getByRole("listitem").filter({ hasText: new RegExp(name) });
const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });

/**
 * Opens Schedule from Friends once Friends shows `loaded`. The shell's share notices take the
 * first friend list they get as known, so only a change after that list arrives is news.
 */
async function scheduleAfterFriendsLoad(page: Page, loaded: Locator) {
  await page.goto("/friends");
  await expect(loaded).toBeVisible();
  await page.getByRole("navigation", { name: "Main" }).locator("visible=true").getByRole("link", { name: "Schedule", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Schedule" })).toBeVisible();
}
const today = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(new Date());

type Accounts = Parameters<Parameters<typeof test>[2]>[0]["accounts"];

/** Two friends who share with each other and have a direct thread; `aShowsEarnings` is what A lets B see. */
async function pair(accounts: Accounts, { aShowsEarnings = false } = {}) {
  const [a, b] = await Promise.all([accounts.create({ firstName: "Ada" }), accounts.create({ firstName: "Bea" })]);
  const ids = await accounts.seed(a, (convexA, aId) =>
    accounts.seed(b, async (convexB, bId) => {
      await convexB.mutation(api.sharing.shareBack, { recipient_id: aId, show_earnings: false });
      await convexA.mutation(api.sharing.shareBack, { recipient_id: bId, show_earnings: aShowsEarnings });
      const thread = (await convexA.mutation(api.threads.getOrCreateDirect, { other_user_id: bId })) as { thread_id: string };
      return { aId, bId, threadId: thread.thread_id };
    }),
  );
  return { a, b, ...ids };
}

/** A second browser with the same viewport, touch and locale as the test's project. */
async function secondPage(browser: Browser) {
  const { viewport, hasTouch, isMobile, deviceScaleFactor, userAgent, locale, colorScheme, baseURL } = test.info().project.use;
  const context = await browser.newContext({ viewport, hasTouch, isMobile, deviceScaleFactor, userAgent, locale, colorScheme, baseURL, timezoneId: ZONE });
  return { context, page: await context.newPage() };
}

/** Stages one of the viewer's shifts from the open chat's attachment drawer (the composer's shift calendar). */
async function attachShift(page: Page) {
  await page.getByRole("button", { name: "Open attachments" }).click();
  await shot(page, "friends-chat", "drawer");
  await page.getByRole("button", { name: "Shift calendar" }).click();
  const picker = page.getByRole("dialog", { name: "Select shift" });
  await expect(picker.getByTestId("shift-row")).toBeVisible();
  await settled(picker);
  await shot(page, "friends-chat", "shift-picker");
  await picker.getByTestId("shift-row").getByRole("button").first().click();
  await expect(picker).toBeHidden();
}

/** Mean per-channel difference between the picture at `src` and each PNG, drawn at the picture's size. */
function differences(page: Page, src: string, pngs: Buffer[]) {
  return page.evaluate(
    async ({ src, pngs }) => {
      const pixels = async (blob: Blob, width?: number, height?: number) => {
        const bitmap = await createImageBitmap(blob);
        const canvas = new OffscreenCanvas(width ?? bitmap.width, height ?? bitmap.height);
        const context = canvas.getContext("2d")!;
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        return context.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      const picture = await (await fetch(src)).blob();
      const { width, height } = await createImageBitmap(picture);
      const staged = await pixels(picture);
      return Promise.all(
        pngs.map(async (base64) => {
          const other = await pixels(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))]), width, height);
          let sum = 0;
          for (let i = 0; i < staged.length; i += 1) sum += Math.abs(staged[i] - other[i]);
          return sum / staged.length;
        }),
      );
    },
    { src, pngs: pngs.map((png) => png.toString("base64")) },
  );
}

/** One 09:00-17:00 shift today at 200 kr an hour, and the owner's zone set. */
async function seedShift(accounts: Accounts, user: TestUser) {
  return accounts.seed(user, async (convex, userId) => {
    const base = { expected_user_id: userId, payroll_revision: PAYROLL };
    await convex.mutation(api.scheduleTimeZone.setMine, { time_zone: ZONE, expected_user_id: userId });
    const job = randomUUID();
    await convex.mutation(api.jobs.insert, { ...base, row: { id: job, name: "Harbor Café", color: "#3B82F6", is_default: true, sort_order: 0, currency: "kr" } });
    await convex.mutation(api.wageSnapshots.insert, {
      ...base,
      row: { id: randomUUID(), job_id: job, hourly_wage: 200, supplements: { rules: [] }, overtime: { enabled: false, weeklyThresholdHours: 40, rules: [] }, tax_enabled: false, break_enabled: false },
    });
    const shift = randomUUID();
    await convex.mutation(api.userShifts.insert, { ...base, row: { id: shift, job_id: job, shift_date: today, start_time: "09:00", end_time: "17:00" } });
    return { job, base, shift };
  });
}

test("the friend card shows the last message and typing, and a tap opens the chat", async ({ page, browser, accounts }) => {
  const p = await pair(accounts);
  const other = await secondPage(browser);
  const pageB = other.page;
  try {
    await accounts.signIn(page, p.a);
    await accounts.signIn(pageB, p.b);
    await pageB.goto("/friends");
    await expect(card(pageB, "Ada")).toBeVisible();

    // A writes in the chat; B's card shows the message as a new, unread bubble.
    await page.goto(`/friends/chat/${p.threadId}`);
    await composer(page).fill("Hei fra A");
    await page.getByRole("button", { name: "Send message" }).click();
    const bubbleB = card(pageB, "Ada").getByTestId("card-bubble");
    await expect(bubbleB).toHaveText("Hei fra A");
    await expect(bubbleB).toHaveAttribute("data-state", "incomingUnread");
    await expect(card(pageB, "Ada").getByLabel("1 unread")).toBeVisible();
    await shot(pageB, "friends-chat", "card-unread");

    // A's own card for B says sent until B opens the chat.
    await page.goto("/friends");
    await expect(card(page, "Bea").getByTestId("card-bubble")).toHaveAttribute("data-state", "outgoingSent");

    // Tapping the card, not the avatar, opens the chat and reads the message.
    await card(pageB, "Ada").getByRole("button", { name: /Ada/ }).click();
    await expect(pageB).toHaveURL(new RegExp(`/friends/chat/${p.threadId}$`));
    await expect(card(page, "Bea").getByTestId("card-bubble")).toHaveAttribute("data-state", "outgoingOpened");

    // B typing shows three dots on A's card instead of the bubble.
    await composer(pageB).fill("Skriver");
    await expect(card(page, "Bea").getByTestId("card-typing")).toBeVisible();
    await shot(page, "friends-chat", "card-typing");
    await composer(pageB).fill("");
    await expect(card(page, "Bea").getByTestId("card-typing")).toBeHidden({ timeout: 10_000 });

    // The avatar and a long press (a context menu) open the profile; the card itself opens the chat.
    await card(page, "Bea").getByRole("link", { name: "View profile" }).click();
    await expect(page).toHaveURL(new RegExp(`/friends/${p.bId}\\?profile=true$`));
    await expect(page.getByRole("dialog", { name: /Bea/ })).toBeVisible();
    await page.goto("/friends");
    await card(page, "Bea").getByRole("button", { name: /Bea/ }).dispatchEvent("contextmenu");
    await expect(page).toHaveURL(new RegExp(`/friends/${p.bId}\\?profile=true$`));
    await page.goto("/friends");
    await card(page, "Bea").getByRole("button", { name: /Bea/ }).click();
    await expect(page).toHaveURL(new RegExp(`/friends/chat/${p.threadId}$`));
  } finally {
    await other.context.close();
  }
});

test("a shift sent to chat arrives as a card with pay, opens the sender's calendar and can be forwarded", async ({ page, browser, accounts }) => {
  const p = await pair(accounts, { aShowsEarnings: true });
  await seedShift(accounts, p.a);
  const other = await secondPage(browser);
  const pageB = other.page;
  try {
    await accounts.signIn(page, p.a);
    await accounts.signIn(pageB, p.b);

    // A picks the shift's "Send to chat" and chooses Bea: it waits in the composer.
    await page.goto("/schedule");
    await expect(page.getByRole("heading", { level: 1, name: "Schedule" })).toBeVisible();
    const list = page.getByRole("button", { name: "Show list" });
    await expect(list.or(page.getByTestId("schedule-list")).first()).toBeVisible();
    if (await list.isVisible()) await list.click();
    await expect(page.getByTestId("schedule-list")).toBeVisible();
    await page.getByTestId("shift-row").getByRole("button").first().click();
    const details = page.getByRole("dialog", { name: "Shift Details" });
    await settled(details);
    await details.getByRole("button", { name: "More" }).click();
    await page.getByRole("menuitem", { name: "Send to chat" }).click();
    const picker = page.getByRole("dialog", { name: "Send to chat" });
    await expect(picker.getByRole("button", { name: /Bea/ })).toBeVisible();
    await expect(picker).toBeInViewport({ ratio: 0.98 });
    await shot(page, "friends-chat", "send-to-chat");
    await picker.getByRole("button", { name: /Bea/ }).click();
    await expect(page).toHaveURL(new RegExp(`/friends/chat/${p.threadId}$`));
    const staged = page.getByTestId("staged-snapshot");
    await expect(staged).toContainText("09:00–17:00");
    await expect(staged).toContainText("1,600 kr");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByTestId("staged-snapshot")).toBeHidden();

    // The composer's shift calendar stages the same shift with Ada's pay, which Bea may see.
    await attachShift(page);
    await expect(staged).toContainText("09:00–17:00");
    await expect(staged).toContainText("1,600 kr");
    await page.getByRole("button", { name: "Remove attachment" }).click();
    await expect(staged).toBeHidden();

    // B sees the card with Ada's pay, and the chat header previews Ada's shift.
    await pageB.goto(`/friends/chat/${p.threadId}`);
    const snapshot = pageB.getByTestId("shift-snapshot");
    await expect(snapshot).toContainText("09:00–17:00");
    await expect(snapshot).toContainText("1,600 kr");
    await expect(snapshot).toContainText("Harbor Café");
    await expect.poll(() => snapshot.getByText("Harbor Café").evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    await expect(pageB.getByTestId("chat-shift-preview")).toContainText("09:00 – 17:00");
    await shot(pageB, "friends-chat", "thread-snapshot");

    // Tapping the card opens Ada's calendar on that shift.
    await snapshot.getByRole("button").click();
    await expect(pageB).toHaveURL(new RegExp(`/friends/${p.aId}`));
    await expect(pageB.getByRole("heading", { level: 1, name: /Ada/ })).toBeVisible();

    // Forwarding it back keeps Ada's earnings out: B does not own the shift.
    await pageB.goBack();
    const bubble = pageB.getByTestId("shift-snapshot");
    await expect(bubble).toBeVisible();
    if (await pageB.evaluate(() => matchMedia("(pointer: coarse)").matches)) {
      await bubble.dispatchEvent("contextmenu");
      await settled(pageB.getByRole("dialog"));
      await pageB.getByRole("button", { name: "Forward", exact: true }).click();
    } else {
      await bubble.click({ button: "right" });
      await pageB.getByRole("menuitem", { name: "Forward", exact: true }).click();
    }
    const forward = pageB.getByRole("dialog", { name: "Send to chat" });
    await expect(forward.getByRole("button", { name: /Ada/ })).toBeVisible();
    await expect(forward).toBeInViewport({ ratio: 0.98 });
    await forward.getByRole("button", { name: /Ada/ }).click();
    await expect(pageB.getByTestId("staged-snapshot")).toContainText("09:00–17:00");
    await expect(pageB.getByTestId("staged-snapshot")).not.toContainText("1,600");
    await pageB.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByTestId("shift-snapshot")).toHaveCount(2);
    await expect(page.getByTestId("shift-snapshot").last()).not.toContainText("1,600");
  } finally {
    await other.context.close();
  }
});

test("a new sharer and a new shift raise a notice on any tab", async ({ page, accounts }) => {
  const [a, b] = await Promise.all([accounts.create({ firstName: "Ada" }), accounts.create({ firstName: "Bea" })]);
  const aId = await accounts.seed(a, async (_c, id) => id);
  await accounts.signIn(page, a);
  await scheduleAfterFriendsLoad(page, page.getByRole("heading", { level: 2, name: "See when your friends work" }));

  await accounts.seed(b, (convex) => convex.mutation(api.sharing.shareBack, { recipient_id: aId, show_earnings: false }));
  const toasts = page.getByRole("region", { name: "Notifications" });
  await expect(toasts.getByText("Bea Testesen is sharing shifts with you")).toBeVisible();

  await seedShift(accounts, b);
  await expect(toasts.getByText("Added a shift", { exact: true })).toBeVisible();
  await shot(page, "friends-chat", "notice");
});

test("a share push that reaches the open app first is the only notice of the new sharer", async ({ page, accounts }) => {
  const [a, b] = await Promise.all([accounts.create({ firstName: "Ada" }), accounts.create({ firstName: "Bea" })]);
  const aId = await accounts.seed(a, async (_c, id) => id);
  const bId = await accounts.seed(b, async (_c, id) => id);
  await accounts.signIn(page, a);
  await page.goto("/friends");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  // public/sw.js offers a share push to the focused app, which takes it. The share notices that take it mount a
  // moment after the shell, so the push is offered again until they have; a repeat within minutes is the same news.
  const toasts = page.getByRole("region", { name: "Notifications" });
  await expect(async () => {
    await page.evaluate(
      (url) =>
        navigator.serviceWorker.dispatchEvent(
          new MessageEvent("message", {
            data: { type: "tidex:offerPush", message: { type: "share_started", title: "Bea is sharing shifts with you", body: "Tap to see Bea's shifts", url, messageId: null } },
          }),
        ),
      `/friends/${bId}`,
    );
    await expect(toasts.getByText("Tap to see Bea's shifts")).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 30_000 });

  await accounts.seed(b, (convex) => convex.mutation(api.sharing.shareBack, { recipient_id: aId, show_earnings: false }));
  await expect(card(page, "Bea")).toBeVisible();
  // The live list's own notice would come with the card. A retrying check would wait for the toast to time out.
  await page.waitForTimeout(1000);
  expect(await toasts.getByText("Bea Testesen is sharing shifts with you").count()).toBe(0);
  // Her first shift is news of its own.
  await seedShift(accounts, b);
  await expect(toasts.getByText("Added a shift", { exact: true })).toBeVisible();
});

test("each new shift of a friend is news, and a push about the same shifts is not", async ({ page, accounts }) => {
  const [a, b, c] = await Promise.all([accounts.create({ firstName: "Ada" }), accounts.create({ firstName: "Bea" }), accounts.create({ firstName: "Cy" })]);
  const aId = await accounts.seed(a, async (_c, id) => id);
  // Cy already shares with Ada when she opens the app. A shift Cy adds is how the test knows the live list has caught up.
  const [cy] = await Promise.all([
    seedShift(accounts, c),
    accounts.seed(c, (convex) => convex.mutation(api.sharing.shareBack, { recipient_id: aId, show_earnings: false })),
  ]);
  await accounts.signIn(page, a);
  await scheduleAfterFriendsLoad(page, card(page, "Cy"));
  const bId = await accounts.seed(b, async (convex, id) => {
    await convex.mutation(api.sharing.shareBack, { recipient_id: aId, show_earnings: false });
    return id;
  });
  const toasts = page.getByRole("region", { name: "Notifications" });
  // A dismissed toast can show again, inert and fading out, when the next one arrives; only the others are notices.
  const shown = toasts.locator("li:not([inert])");
  const dismissAll = async () => {
    // Each dismissal re-renders the list, so click the first until none is left.
    const close = toasts.getByRole("button", { name: "Dismiss" });
    while ((await close.count()) > 0) await close.first().click();
    await expect(toasts.getByRole("button", { name: "Dismiss" })).toHaveCount(0);
  };
  // A retrying check would wait for the toast to time out.
  const expectNoToast = async (text: string) => {
    await page.waitForTimeout(1000);
    expect(await shown.getByText(text, { exact: true }).count()).toBe(0);
  };
  await expect(shown.getByText("Bea Testesen is sharing shifts with you")).toBeVisible();
  await dismissAll();

  const added = shown.getByText("Added a shift", { exact: true });
  const { job, base, shift: first } = await seedShift(accounts, b);
  await expect(added).toBeVisible();
  await dismissAll();
  const plusDays = (days: number) => {
    const date = new Date(`${today}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  };
  const addShift = (id: string, date: string, start = "09:00", end = "17:00") =>
    accounts.seed(b, (convex) => convex.mutation(api.userShifts.insert, { ...base, row: { id, job_id: job, shift_date: date, start_time: start, end_time: end } }));
  // A minute later she adds one on another day.
  const second = randomUUID();
  await addShift(second, plusDays(1));
  await expect(added).toBeVisible();
  await dismissAll();

  // public/sw.js offers the batched push to the focused app, with the shifts it covers.
  const push = (shiftIds: string[], dates: string[], body: string) =>
    page.evaluate(
      ({ url, body, shiftIds }) =>
        navigator.serviceWorker.dispatchEvent(
          new MessageEvent("message", { data: { type: "tidex:offerPush", message: { type: "shared_shift_added", title: "Bea", body, url, messageId: null, shiftIds } } }),
        ),
      { url: `/friends/${bId}?dates=${dates.join(",")}`, body, shiftIds },
    );
  await push([first, second], [today, plusDays(1)], "Added 2 shifts");
  await expectNoToast("Added 2 shifts");
  // A shift beyond the two months the live list holds reaches the app only by push.
  await push([first, second, randomUUID()], [today, plusDays(1), plusDays(60)], "Added 3 shifts");
  await expect(shown.getByText("Added 3 shifts")).toBeVisible();
  await dismissAll();

  // When a push reaches the app before the live list has its shift, the live list stays quiet about that shift.
  const third = randomUUID();
  await push([third], [plusDays(2)], "Added 1 shift");
  await expect(shown.getByText("Added 1 shift", { exact: true })).toBeVisible();
  await dismissAll();
  // Cy's shift commits after Bea's, so the live list that brings Cy's notice already holds Bea's shift.
  await accounts.seed(c, (convexC) =>
    accounts.seed(b, async (convexB) => {
      await convexB.mutation(api.userShifts.insert, { ...base, row: { id: third, job_id: job, shift_date: plusDays(2), start_time: "09:00", end_time: "17:00" } });
      await convexC.mutation(api.userShifts.insert, {
        ...cy.base,
        row: { id: randomUUID(), job_id: cy.job, shift_date: plusDays(2), start_time: "09:00", end_time: "17:00" },
      });
    }),
  );
  const noticeFrom = (name: string) => shown.filter({ hasText: name });
  await expect(noticeFrom("Cy Testesen")).toContainText("Added a shift");
  expect(await noticeFrom("Bea Testesen").count()).toBe(0);
  await dismissAll();
  // A second shift that day is news, once.
  const fourth = randomUUID();
  await addShift(fourth, plusDays(2), "18:00", "22:00");
  await expect(added).toBeVisible();
  await dismissAll();
  await push([fourth], [plusDays(2)], "Added 1 shift");
  await expectNoToast("Added 1 shift");
});

test("friend settings wait for the network and say so", async ({ page, context, accounts }) => {
  const p = await pair(accounts);
  await accounts.signIn(page, p.a);
  await page.goto(`/friends/${p.bId}`);
  await page.getByRole("button", { name: "Bea, View profile" }).click();
  const toggle = page.getByRole("switch", { name: "Notify me of Bea's shifts" });
  await expect(toggle).toBeEnabled();
  await context.setOffline(true);
  await expect(page.getByText("Connect to the internet to manage sharing.")).toBeVisible();
  await expect(toggle).toBeDisabled();
  // Friends screens show no sync pill, as on iOS, because it would cover the friend's name.
  await expect(page.getByTestId("sync-pill")).toHaveCount(0);
  await shot(page, "friends-chat", "offline");
  await context.setOffline(false);
  await expect(toggle).toBeEnabled();
});

test("a friend's shift goes to chat without their pay, and a month goes as an image", async ({ page, accounts }) => {
  const p = await pair(accounts, { aShowsEarnings: true });
  await seedShift(accounts, p.a);
  await accounts.seed(p.b, async (convex, bId) => {
    const base = { expected_user_id: bId, payroll_revision: PAYROLL };
    const job = randomUUID();
    await convex.mutation(api.jobs.insert, { ...base, row: { id: job, name: "Library", is_default: true, sort_order: 0, currency: "kr" } });
    await convex.mutation(api.wageSnapshots.insert, {
      ...base,
      row: { id: randomUUID(), job_id: job, hourly_wage: 150, supplements: { rules: [] }, overtime: { enabled: false, weeklyThresholdHours: 40, rules: [] }, tax_enabled: false, break_enabled: false },
    });
    await convex.mutation(api.userShifts.insert, { ...base, row: { id: randomUUID(), job_id: job, shift_date: today, start_time: "10:00", end_time: "14:00" } });
  });
  await accounts.signIn(page, p.b);

  // Bea opens Ada's shift, which shows Ada's pay, and sends it on: the card keeps the hours and drops the pay.
  await page.goto(`/friends/${p.aId}?date=${today}`);
  await page.getByRole("button", { name: "Show list" }).click();
  await page.getByRole("button", { name: /09:00–17:00/ }).click();
  const details = page.getByRole("dialog", { name: "Shift Details" });
  await settled(details);
  await expect(details).toContainText("1,600");
  await details.getByRole("button", { name: "Share Shift" }).click();
  const destination = page.getByRole("dialog", { name: "Share Shift" }).filter({ hasText: "Send to chat" });
  await settled(destination);
  await expect(destination.getByRole("button", { name: "Share as image" })).toBeVisible();
  await destination.getByRole("button", { name: "Send to chat" }).click();
  const picker = page.getByRole("dialog", { name: "Send to chat" });
  await expect(picker).toBeInViewport({ ratio: 0.98 });
  await picker.getByRole("button", { name: /Ada/ }).click();
  await expect(page).toHaveURL(new RegExp(`/friends/chat/${p.threadId}$`));
  const staged = page.getByTestId("staged-snapshot");
  await expect(staged).toContainText("09:00–17:00");
  await expect(staged).not.toContainText("1,600");
  await page.getByRole("button", { name: "Remove attachment" }).click();

  // Bea's own shift from the composer's shift calendar leaves her pay out: she doesn't show Ada her earnings.
  await attachShift(page);
  await expect(staged).toContainText("10:00–14:00");
  await expect(staged).not.toContainText("600");
  await page.getByRole("button", { name: "Remove attachment" }).click();

  // The month goes into a chat as a picture waiting in the composer.
  await page.goto("/schedule");
  // The list view has no share button, as on iOS; the friend's schedule left this view stored.
  const calendar = page.getByRole("button", { name: "Show calendar" });
  await expect(calendar.or(page.getByRole("button", { name: "Share Month" })).first()).toBeVisible();
  if (await calendar.isVisible()) await calendar.click();
  await page.getByRole("button", { name: "Share Month" }).click();
  const month = page.getByRole("dialog", { name: "Share Month" }).filter({ hasText: "Send to chat" });
  await settled(month);
  // As an image it downloads where the browser has no share sheet for files.
  await month.getByRole("button", { name: "Share as image" }).click();
  const options = page.getByTestId("share-month");
  await expect(options.getByRole("button", { name: "Show earnings" })).toBeEnabled();
  const download = page.waitForEvent("download");
  await options.getByRole("button", { name: "Hide earnings" }).click();
  const png = await readFile(await (await download).path());
  expect([...png.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  await mkdir("e2e/screenshots/share", { recursive: true });
  await writeFile(`e2e/screenshots/share/month-${test.info().project.name}.png`, png);
  await expect(options).toBeHidden();
  await page.getByRole("button", { name: "Share Month" }).click();
  await settled(month);
  await month.getByRole("button", { name: "Share as image" }).click();
  await expect(options.getByRole("button", { name: "Show earnings" })).toBeEnabled();
  await expect(options).toBeInViewport({ ratio: 1 });
  const withPay = page.waitForEvent("download");
  await options.getByRole("button", { name: "Show earnings" }).click();
  const pngWithPay = await readFile(await (await withPay).path());
  await expect(options).toBeHidden();
  await page.getByRole("button", { name: "Share Month" }).click();
  await settled(month);
  await month.getByRole("button", { name: "Send to chat" }).click();
  const monthPicker = page.getByRole("dialog", { name: "Send to chat" });
  await expect(monthPicker).toBeInViewport({ ratio: 0.98 });
  await monthPicker.getByRole("button", { name: /Ada/ }).click();
  await expect(page).toHaveURL(new RegExp(`/friends/chat/${p.threadId}$`));
  const picture = page.getByRole("list", { name: "Photo" }).locator("img");
  await expect(picture).toBeVisible();

  // The picture waits in the composer when Bea leaves the chat and comes back.
  await page.goBack();
  await expect(page.getByRole("button", { name: "Share Month" })).toBeVisible();
  await page.goForward();
  await expect(picture).toBeVisible();

  // It is the image without Bea's pay, since Ada doesn't see her earnings.
  const [toHidden, toShown] = await differences(page, (await picture.getAttribute("src"))!, [png, pngWithPay]);
  expect(toHidden).toBeLessThan(toShown);
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("list", { name: "Photo" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Your photo" })).toHaveCount(1);
});

test("a month waiting in the chat with pay goes out without it once the friend may no longer see the pay", async ({ page, browser, accounts }, info) => {
  test.skip(info.project.name !== "desktop", "The friend list sits beside the chat only on wide screens, and each run creates two Clerk users.");
  const p = await pair(accounts, { aShowsEarnings: true });
  await seedShift(accounts, p.a);
  await accounts.signIn(page, p.a);
  await page.goto("/schedule");
  const calendar = page.getByRole("button", { name: "Show calendar" });
  await expect(calendar.or(page.getByRole("button", { name: "Share Month" })).first()).toBeVisible();
  if (await calendar.isVisible()) await calendar.click();

  // Both pictures as Share as image draws them, to tell which one Bea gets.
  const month = page.getByRole("dialog", { name: "Share Month" }).filter({ hasText: "Send to chat" });
  const options = page.getByTestId("share-month");
  const download = async (choice: "Hide earnings" | "Show earnings") => {
    await page.getByRole("button", { name: "Share Month" }).click();
    await settled(month);
    await month.getByRole("button", { name: "Share as image" }).click();
    await expect(options.getByRole("button", { name: "Show earnings" })).toBeEnabled();
    const file = page.waitForEvent("download");
    await options.getByRole("button", { name: choice }).click();
    const png = await readFile(await (await file).path());
    await expect(options).toBeHidden();
    return png;
  };
  const withoutPay = await download("Hide earnings");
  const withPay = await download("Show earnings");

  await page.getByRole("button", { name: "Share Month" }).click();
  await settled(month);
  await month.getByRole("button", { name: "Send to chat" }).click();
  await page.getByRole("dialog", { name: "Send to chat" }).getByRole("button", { name: /Bea/ }).click();
  await expect(page).toHaveURL(new RegExp(`/friends/chat/${p.threadId}$`));
  const staged = page.getByRole("list", { name: "Photo" }).locator("img");
  await expect(staged).toBeVisible();
  const [stagedToHidden, stagedToShown] = await differences(page, (await staged.getAttribute("src"))!, [withoutPay, withPay]);
  expect(stagedToShown).toBeLessThan(stagedToHidden);

  // Ada stops showing Bea her earnings on another device while the picture waits.
  await accounts.seed(p.a, (convex) => convex.mutation(api.sharing.updateMyShare, { viewer_id: p.bId, show_earnings: false }));
  await card(page, "Bea").getByRole("link", { name: "View profile" }).click();
  await expect(page.getByRole("switch", { name: "Show Bea my earnings" })).not.toBeChecked();
  await page.keyboard.press("Escape");
  await card(page, "Bea").getByRole("button", { name: /Bea/ }).click();
  await expect(staged).toBeVisible();
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("button", { name: "Your photo" })).toHaveCount(1);

  const other = await secondPage(browser);
  try {
    await accounts.signIn(other.page, p.b);
    await other.page.goto(`/friends/chat/${p.threadId}`);
    const received = other.page.getByRole("button", { name: /Photo from Ada/ }).locator("img");
    await expect(received).toHaveAttribute("src", /^blob:/);
    const [toHidden, toShown] = await differences(other.page, (await received.getAttribute("src"))!, [withoutPay, withPay]);
    expect(toHidden).toBeLessThan(toShown);
  } finally {
    await other.context.close();
  }
});

test("the chat menu has no mute and still reports a user after blocking", async ({ page, accounts }) => {
  const p = await pair(accounts);
  await accounts.signIn(page, p.a);
  await page.goto(`/friends/chat/${p.threadId}`);
  await page.getByRole("button", { name: "More actions" }).click();
  await expect(page.getByRole("menuitem", { name: "Report user" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /mute/i })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Block user" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Block user" }).click();
  await expect(composer(page)).toBeHidden();
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Report user" }).click();
  await expect(page.getByRole("dialog", { name: "Report user" })).toBeVisible();
});
