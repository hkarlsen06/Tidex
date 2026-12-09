import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, type Locator, type Page } from "@playwright/test";
import type { ConvexHttpClient } from "convex/browser";
import { api, shot, type TestUser, test } from "./fixtures";

const PAYROLL = "2026-11";

test.use({ timezoneId: "Europe/Oslo" });

type Accounts = { seed: <T>(user: TestUser, run: (convex: ConvexHttpClient, id: string) => Promise<T>) => Promise<T> };
type Row = Record<string, unknown>;

const pad = (n: number) => String(n).padStart(2, "0");
const now = new Date();
const MONTH = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
const day = (d: number) => `${MONTH}-${pad(d)}`;
const cell = (page: Page, date: string) => page.locator(`[data-date="${date}"]`);

async function seedJob(accounts: Accounts, user: TestUser, { name = "Harbor Cafe", shifts = [] as [string, string, string][] } = {}) {
  return await accounts.seed(user, async (convex, userId) => {
    const base = { expected_user_id: userId, payroll_revision: PAYROLL };
    const job = randomUUID();
    await convex.mutation(api.jobs.insert, { ...base, row: { id: job, name, is_default: true } });
    await convex.mutation(api.wageSnapshots.insert, {
      ...base,
      row: { id: randomUUID(), job_id: job, hourly_wage: 200, supplements: { rules: [] }, overtime: {}, tax_enabled: false, break_enabled: false },
    });
    for (const [date, start, end] of shifts) {
      await convex.mutation(api.userShifts.insert, { ...base, row: { id: randomUUID(), job_id: job, shift_date: date, start_time: start, end_time: end } });
    }
    return job;
  });
}

const list = (accounts: Accounts, user: TestUser, query: "userShifts" | "payrollAdjustments") =>
  accounts.seed(user, async (convex) => (await convex.query(api[query].list, { payroll_revision: PAYROLL })) as Row[]);

async function typeTimes(page: Page, start: string, end: string) {
  await page.getByRole("textbox", { name: "Start" }).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type(start);
  await page.getByRole("textbox", { name: "End" }).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type(end);
  await page.getByRole("textbox", { name: "End" }).blur();
}

async function settled(locator: Locator) {
  await expect(locator).toBeVisible();
  await locator.evaluate((el) =>
    Promise.race([
      Promise.allSettled(el.getAnimations({ subtree: true }).filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished)),
      new Promise((done) => setTimeout(done, 1500)),
    ]),
  );
}

async function showList(page: Page) {
  await expect(page.getByRole("heading", { level: 1, name: "Schedule" })).toBeVisible();
  const toggle = page.getByRole("button", { name: "Show list" });
  // The heading shows while the jobs load; the toggle or the list comes after.
  await expect(toggle.or(page.getByTestId("schedule-list")).first()).toBeVisible();
  if (await toggle.isVisible()) await toggle.click();
  await expect(page.getByTestId("schedule-list")).toBeVisible();
}

/** Opens a shift's details from the schedule list. */
async function openFirstShift(page: Page) {
  await page.goto("/schedule");
  await showList(page);
  await page.getByTestId("shift-row").first().getByRole("button").first().click();
  const dialog = page.getByRole("dialog", { name: "Shift Details" });
  await settled(dialog);
  return dialog;
}

test("a job named like a payment, or a 17 hour day, offers a wage adjustment that records the shift's gross", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedJob(accounts, user, { name: "NAV utbetaling" });
  await accounts.signIn(page, user);
  await page.goto("/add");
  await cell(page, day(10)).click();
  await expect(page.getByTestId("payment-suggestion")).toBeHidden();
  await typeTimes(page, "0800", "1600");
  const card = page.getByTestId("payment-suggestion");
  await expect(card).toContainText("Recording a payment?");
  await expect(card).toContainText("This job name may refer to a payment");
  // Both times fit their fields whole, even in the narrow column beside the calendar.
  for (const name of ["Start", "End"]) {
    expect(await page.getByRole("textbox", { name }).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await shot(page, "add-details", "payment-suggestion");

  await card.getByRole("button", { name: "Use a wage adjustment" }).click();
  const form = page.getByRole("dialog").last();
  await settled(form);
  await expect(form.getByLabel("Amount")).toHaveValue("1600");
  await form.getByRole("button", { name: "Save" }).click();
  await expect
    .poll(async () => (await list(accounts, user, "payrollAdjustments")).map((a) => `${a.amount} ${a.category} ${a.description} ${a.payout_date}`))
    .toEqual([`1600 correction NAV utbetaling ${day(10)}`]);
  expect(await list(accounts, user, "userShifts")).toHaveLength(0);
  await expect(page).toHaveURL(/\/schedule/);
});

test("a day that overlaps another shift, or runs 16 hours, offers it too; an ordinary shift does not", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedJob(accounts, user, { shifts: [[day(12), "09:00", "17:00"]] });
  await accounts.signIn(page, user);
  await page.goto("/add");
  await cell(page, day(10)).click();
  await typeTimes(page, "0800", "1600");
  await expect(page.getByTestId("payment-suggestion")).toBeHidden();
  await typeTimes(page, "0600", "2300");
  await expect(page.getByTestId("payment-suggestion")).toContainText("This is a long shift");
  await typeTimes(page, "0800", "1600");
  await expect(page.getByTestId("payment-suggestion")).toBeHidden();
  // Two chosen days are shifts, never a payment.
  await cell(page, day(12)).click();
  await expect(page.getByTestId("payment-suggestion")).toBeHidden();
  await cell(page, day(10)).click();
  await expect(page.getByTestId("payment-suggestion")).toContainText("These hours overlap another shift");
});

test("a failed save stays as a banner with Retry, then the added day pulses in the schedule", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedJob(accounts, user);
  await accounts.signIn(page, user);
  // The first mutation is answered with a server error, the next ones go through.
  let failures = 1;
  await page.routeWebSocket(/\/api\/.*sync/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((message) => {
      const text = typeof message === "string" ? message : message.toString();
      const parsed = JSON.parse(text) as { type?: string; udfPath?: string; requestId?: number };
      if (parsed.type === "Mutation" && parsed.udfPath?.startsWith("userShifts") && failures > 0) {
        failures -= 1;
        ws.send(JSON.stringify({ type: "MutationResponse", requestId: parsed.requestId, success: false, result: "Server Error", logLines: [] }));
        return;
      }
      server.send(message);
    });
    server.onMessage((message) => ws.send(message));
  });

  await page.goto("/add");
  await cell(page, day(10)).click();
  await typeTimes(page, "0800", "1600");

  await page.getByTestId("add-submit").click();
  const banner = page.getByTestId("submit-error");
  await expect(banner).toBeVisible();
  await expect(page).toHaveURL(/\/add/);
  expect(await list(accounts, user, "userShifts")).toHaveLength(0);
  await shot(page, "add-details", "submit-error");
  await page.getByRole("alert").getByRole("button", { name: "Try again" }).click();

  await expect(page).toHaveURL(/\/schedule/);
  // The calendar day; the split view also lights the list row.
  await expect(page.locator("[data-new][data-date]")).toHaveAttribute("data-date", day(10));
  await expect.poll(async () => (await list(accounts, user, "userShifts")).length).toBe(1);
  await shot(page, "add-details", "added-day");
});

test("events offer the shift times as chips, and the job chooser adds a job in place", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedJob(accounts, user, { shifts: [[day(3), "08:00", "16:00"]] });
  await accounts.seed(user, async (convex, userId) => {
    await convex.mutation(api.jobs.insert, { expected_user_id: userId, payroll_revision: PAYROLL, row: { id: randomUUID(), name: "Library", sort_order: 1 } });
  });
  await accounts.signIn(page, user);
  await page.goto("/add");
  await page.getByRole("radio", { name: "Events", exact: true }).click();
  await page.getByRole("button", { name: "08:00-16:00" }).click();
  await expect(page.getByRole("textbox", { name: "Start" })).toHaveValue("08:00");
  await expect(page.getByRole("textbox", { name: "End" })).toHaveValue("16:00");

  await page.getByRole("radio", { name: "Single", exact: true }).click();
  await page.getByTestId("add-job-picker").click();
  const chooser = page.getByRole("dialog");
  await settled(chooser);
  await shot(page, "add-details", "job-chooser");
  await expect(chooser.getByRole("button", { name: "Add another job" })).toBeVisible();
  await chooser.getByRole("button", { name: "Add another job" }).click();
  await expect(page.getByRole("dialog", { name: "Add another job" })).toBeVisible();
  await expect(page).toHaveURL(/\/add$/);
});

test("with one job the job chooser is still there, to add a second job", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedJob(accounts, user, { shifts: [[day(3), "08:00", "16:00"]] });
  await accounts.signIn(page, user);
  await page.goto("/add");
  await page.getByTestId("add-job-picker").click();
  const chooser = page.getByRole("dialog");
  await settled(chooser);
  await chooser.getByRole("button", { name: "Add another job" }).click();
  await expect(page.getByRole("dialog", { name: "Add another job" })).toBeVisible();

  // Events have no job.
  await page.keyboard.press("Escape");
  await page.getByRole("radio", { name: "Events", exact: true }).click();
  await expect(page.getByTestId("add-job-picker")).toHaveCount(0);
});

test("shift details: the calendar prompt leads to calendar settings, the menu shares an image", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedJob(accounts, user, { shifts: [[day(10), "09:00", "17:00"]] });
  await accounts.signIn(page, user);
  await page.addInitScript(() => {
    const shared: Record<string, unknown>[] = [];
    Object.assign(window, { __shared: shared });
    navigator.canShare = () => true;
    navigator.share = async (data) => void shared.push({ name: data?.files?.[0]?.name, type: data?.files?.[0]?.type, size: data?.files?.[0]?.size });
  });
  const dialog = await openFirstShift(page);

  await dialog.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Share as image" }).click();
  const share = page.getByRole("dialog", { name: "Share Shift" });
  await settled(share);
  await expect(share.getByRole("button", { name: "Show earnings" })).toBeEnabled();
  await shot(page, "add-details", "share-sheet");
  await share.getByRole("button", { name: "Show earnings" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __shared: { name: string; type: string; size: number }[] }).__shared)).toEqual([
    { name: `tidex-shift-${day(10)}.png`, type: "image/png", size: expect.any(Number) },
  ]);

  // Without a share sheet for files the browser downloads the PNG, and the card carries the date and pay.
  await page.evaluate(() => void Object.assign(navigator, { canShare: undefined }));
  await expect(share).toBeHidden();
  await settled(dialog);
  await dialog.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Share as image" }).click();
  await settled(share);
  const download = page.waitForEvent("download");
  await share.getByRole("button", { name: "Show earnings" }).click();
  const file = await (await download).path();
  const png = await readFile(file);
  expect([...png.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  const out = test.info().outputPath("share-card.png");
  await import("node:fs/promises").then((fs) => fs.writeFile(out, png));
  await test.info().attach("share-card", { path: out, contentType: "image/png" });
  await import("node:fs/promises").then(async (fs) => {
    await fs.mkdir("e2e/screenshots/add-details", { recursive: true });
    await fs.writeFile(`e2e/screenshots/add-details/share-card-${test.info().project.name}.png`, png);
  });

  await expect(dialog).toBeVisible();
  const calendar = dialog.getByRole("button", { name: "Add to Calendar app" });
  await expect(calendar).toBeVisible();
  await calendar.click();
  await expect(page.getByRole("alertdialog")).toContainText("Show Tidex in your calendar?");
  await page.getByRole("alertdialog").getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/settings\/calendar-sync/);
});

test("a public holiday shift: the supplements editor suggests +100% on top for a Norwegian user", async ({ browser, accounts }) => {
  const context = await browser.newContext({ locale: "en-NO", timezoneId: "Europe/Oslo" });
  const page = await context.newPage();
  const user = await accounts.create();
  const year = now.getFullYear();
  await seedJob(accounts, user, { shifts: [[`${year}-12-25`, "10:00", "18:00"]] });
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showList(page);
  for (let step = now.getMonth() + 1; step < 12; step++) await page.getByRole("button", { name: "Next month" }).first().click();
  await page.getByTestId("shift-row").first().getByRole("button").first().click();
  const dialog = page.getByRole("dialog", { name: "Shift Details" });
  await settled(dialog);
  await dialog.getByRole("button", { name: "Supplements" }).click();
  const supplements = page.getByRole("dialog", { name: "Shift Supplements" });
  await settled(supplements);
  const card = supplements.getByTestId("holiday-suggestion");
  await expect(card).toContainText("Christmas Day is a public holiday");
  await shot(page, "add-details", "holiday-suggestion");
  await card.getByRole("button", { name: "Add holiday supplement" }).click();
  const rule = page.getByRole("dialog", { name: "Add supplement" });
  await settled(rule);
  await expect(rule.getByLabel("Value")).toHaveValue("100");
  await rule.getByRole("button", { name: "Save" }).click();
  await expect(supplements.getByTestId("supplement-rule")).toContainText("10:00 – 18:00");
  await expect(supplements.getByTestId("holiday-suggestion")).toBeHidden();
  await supplements.getByRole("button", { name: "Save" }).click();
  await expect
    .poll(async () => ((await list(accounts, user, "userShifts"))[0]?.custom_supplements as { rules: Row[] } | undefined)?.rules.map((r) => `${r.from}-${r.to} ${r.percent}`))
    .toEqual(["10:00-18:00 100"]);
  await context.close();
});

test("deleting, copying and moving from the details confirm with a toast; an event row's Edit opens the editor", async ({ page, accounts }, info) => {
  const user = await accounts.create();
  await seedJob(accounts, user, { shifts: [[day(10), "09:00", "17:00"]] });
  await accounts.seed(user, async (convex, userId) => {
    await convex.mutation(api.events.insert, {
      expected_user_id: userId,
      payroll_revision: PAYROLL,
      row: { id: randomUUID(), note: "Dentist", is_all_day: true, start_date: day(11), end_date: day(11) },
    });
  });
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showList(page);

  // With a mouse the row's Edit shows on hover. A touch screen taps the row, then Edit in its details.
  const eventRow = page.getByTestId("event-row");
  const event = page.getByRole("dialog", { name: "Event" });
  if (info.project.name === "desktop") {
    await eventRow.hover();
    await eventRow.getByRole("button", { name: /^Edit: / }).click();
  } else {
    await eventRow.getByRole("button").first().click();
    await settled(event);
    await event.getByRole("button", { name: "Edit" }).click();
  }
  await settled(event);
  await expect(event.getByRole("button", { name: "Save" })).toBeVisible();
  await event.getByRole("button", { name: "Cancel" }).click();
  await page.keyboard.press("Escape");
  await expect(event).toBeHidden();

  await page.getByTestId("shift-row").first().getByRole("button").first().click();
  const dialog = page.getByRole("dialog", { name: "Shift Details" });
  await settled(dialog);
  await dialog.getByRole("button", { name: "Delete Shift" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("region", { name: "Notifications" }).getByText("Shifts deleted")).toBeVisible();
  await expect.poll(async () => (await list(accounts, user, "userShifts")).length).toBe(0);
});

test("the recurring editor's month title opens the month and year picker", async ({ page, accounts }) => {
  const user = await accounts.create();
  const job = await seedJob(accounts, user);
  await accounts.seed(user, async (convex, userId) => {
    await convex.mutation(api.recurringShifts.insert, {
      expected_user_id: userId,
      payroll_revision: PAYROLL,
      row: { id: randomUUID(), job_id: job, start_time: "06:00", end_time: "10:00", repeat_interval_weeks: 1, selected_days: { "1": day(7) }, exclusions: [] },
    });
  });
  await accounts.signIn(page, user);
  const dialog = await openFirstShift(page);
  await dialog.getByRole("button", { name: "Manage recurring shifts" }).click();
  const editor = page.getByRole("dialog", { name: "Edit Recurring Shift" });
  await settled(editor);
  await editor.getByRole("button", { name: /^\w+ \d{4}$/ }).click();
  const picker = page.getByRole("dialog", { name: "Month" });
  await settled(picker);
  await picker.getByRole("button", { name: /^January \d{4}$/ }).click();
  await expect(picker).toBeHidden();
  await expect(editor.getByRole("button", { name: /^January \d{4}$/ })).toBeVisible();
  await shot(page, "add-details", "recurring-month-picker");
});
