import { randomUUID } from "node:crypto";
import { expect, type Locator, type Page } from "@playwright/test";
import type { ConvexHttpClient } from "convex/browser";
import { api, isoWeek, shot, type TestUser, test } from "./fixtures";

const PAYROLL = "2026-11";
const WAGE = 200;

test.use({ timezoneId: "Europe/Oslo" });

type Accounts = { seed: <T>(user: TestUser, run: (convex: ConvexHttpClient, id: string) => Promise<T>) => Promise<T> };
type Row = { id: string; shift_date: string; start_time: string; end_time: string; deleted_at?: string | null; exclusions?: string[] };

// Dates come from the current month in Oslo, so the tests never depend on a calendar month.
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(new Date());
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
/** The first Monday of the month: days 1-7, so +14 and +28 stay in most months and +0..+4 always do. */
const monday = (() => {
  let date = `${today.slice(0, 7)}-01`;
  while (new Date(`${date}T00:00:00Z`).getUTCDay() !== 1) date = addDays(date, 1);
  return date;
})();
const monthEnd = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).toISOString().slice(0, 10);

/** `breaks` keeps the wage snapshot's default break deduction, which takes 30 minutes off an 8-hour shift. */
async function seedJob(convex: ConvexHttpClient, userId: string, { breaks = false, tax = false } = {}) {
  const base = { expected_user_id: userId, payroll_revision: PAYROLL };
  const job = randomUUID();
  await convex.mutation(api.jobs.insert, { ...base, row: { id: job, name: "Harbor Cafe", color: "#3B82F6", is_default: true, sort_order: 0, currency: "kr" } });
  await convex.mutation(api.wageSnapshots.insert, {
    ...base,
    row: { id: randomUUID(), job_id: job, hourly_wage: WAGE, supplements: { rules: [] }, overtime: { enabled: false, weeklyThresholdHours: 40, rules: [] }, tax_enabled: tax, ...(tax ? { tax_percentage: 30 } : {}), ...(breaks ? {} : { break_enabled: false }) },
  });
  return { job, base };
}

const shiftRow = (job: string, date: string, start: string, end: string) => ({ id: randomUUID(), job_id: job, shift_date: date, start_time: start, end_time: end });

async function seedShifts(accounts: Accounts, user: TestUser, shifts: [date: string, start: string, end: string][]) {
  return accounts.seed(user, async (convex, userId) => {
    const { job, base } = await seedJob(convex, userId);
    for (const [date, start, end] of shifts) await convex.mutation(api.userShifts.insert, { ...base, row: shiftRow(job, date, start, end) });
    return { job, base };
  });
}

const liveShifts = (accounts: Accounts, user: TestUser) =>
  accounts.seed(user, async (convex) => ((await convex.query(api.userShifts.list, { payroll_revision: PAYROLL })) as Row[]).map((r) => `${r.shift_date} ${r.start_time}-${r.end_time}`).sort());

const cell = (page: Page, date: string) => page.locator(`[data-date="${date}"]`);

/** Narrow screens show one view at a time; the wide layout shows both. */
async function showList(page: Page) {
  await expect(page.getByRole("heading", { level: 1, name: "Schedule" })).toBeVisible();
  const toggle = page.getByRole("button", { name: "Show list" });
  // The heading shows while the jobs load; the toggle or the list comes after.
  await expect(toggle.or(page.getByTestId("schedule-list")).first()).toBeVisible();
  if (await toggle.isVisible()) await toggle.click();
  await expect(page.getByTestId("schedule-list")).toBeVisible();
}
async function showCalendar(page: Page) {
  await expect(page.getByRole("heading", { level: 1, name: "Schedule" })).toBeVisible();
  const toggle = page.getByRole("button", { name: "Show calendar" });
  await expect(toggle.or(page.getByTestId("calendar")).first()).toBeVisible();
  if (await toggle.isVisible()) await toggle.click();
  await expect(page.getByTestId("calendar")).toBeVisible();
}
/** The total of the week holding the seeded shifts, not the empty week the today placeholder opens. */
const weekTotal = (page: Page) => page.locator("[data-week]", { has: page.getByTestId("shift-row") }).getByTestId("week-total");
type Box = { x: number; y: number; width: number; height: number };
/** Like ShiftCardContentLayout, the amount stays whole on one line and clear of the date, the time and the row's menu. */
async function expectRowFits(row: Locator) {
  const box = async (locator: Locator) => (await locator.boundingBox())!;
  const apart = (a: Box, b: Box) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
  const pay = row.getByTestId("shift-pay");
  const lines = await pay.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
  });
  expect(lines).toBe(1);
  const [amount, time] = [await box(pay), await box(row.locator("span.tabular-nums[dir=ltr]"))];
  const actions = row.getByTestId("row-actions");
  const others = [time, await box(row.getByText("Today", { exact: true })), ...((await actions.isVisible()) ? [await box(actions)] : [])];
  for (const other of others) expect(apart(amount, other)).toBe(true);
  expect(apart(time, await box(row.getByText("Not included in total")))).toBe(true);
}
const settled = (locator: ReturnType<Page["locator"]>) => locator.evaluate((el) => Promise.allSettled(el.getAnimations({ subtree: true }).map((a) => a.finished)));

test("shifts on three dates show in the calendar and the list with the engine's pay", async ({ page, accounts }, info) => {
  const user = await accounts.create();
  const [d1, d2, d3] = [monday, addDays(monday, 1), addDays(monday, 2)];
  await seedShifts(accounts, user, [[d1, "09:00", "17:00"], [d2, "08:00", "12:00"], [d3, "10:00", "18:00"]]);
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showCalendar(page);

  await expect(cell(page, d1)).toHaveAttribute("aria-label", /1 shift, 09:00 to 17:00, 1,600 kr/);
  await expect(cell(page, d2)).toHaveAttribute("aria-label", /1 shift, 08:00 to 12:00, 800 kr/);
  await expect(cell(page, d3)).toHaveAttribute("aria-label", /1 shift, 10:00 to 18:00, 1,600 kr/);
  await expect(cell(page, addDays(d3, 1))).not.toHaveAttribute("aria-label", /shift/);
  // The ISO week number sits on Mondays only.
  await expect(cell(page, d1).getByTestId("week-number")).toHaveText(String(isoWeek(d1)));
  await expect(cell(page, d2).getByTestId("week-number")).toHaveCount(0);
  await shot(page, "schedule", "calendar-hours");

  await page.getByRole("radio", { name: "Earnings" }).click();
  await expect(cell(page, d1)).toContainText("1,600");
  await expect(cell(page, d2)).toContainText("800");
  await shot(page, "schedule", "calendar-money");

  // A day with one item opens it directly (presentDayItems).
  await cell(page, d1).click();
  const sheet = page.getByRole("dialog", { name: "Shift Details" });
  await settled(sheet);
  await expect(sheet.getByTestId("shift-details-header")).toContainText("1,600 kr");
  await shot(page, "schedule", "day-opens-details");
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();

  await showList(page);
  const rows = page.getByTestId("schedule-list").getByTestId("shift-row");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0).getByTestId("shift-pay")).toHaveText("1,600 kr");
  await expect(rows.nth(1).getByTestId("shift-pay")).toHaveText("800 kr");
  await expect(rows.nth(2).getByTestId("shift-pay")).toHaveText("1,600 kr");
  await expect(weekTotal(page)).toHaveText("4,000 kr");
  await shot(page, "schedule", "list");

  // A row has no menu, as on iOS. With a mouse its actions show as buttons on hover.
  const first = rows.nth(0);
  const edit = first.getByRole("button", { name: /^Edit: / });
  await expect(first.getByRole("button", { name: /^More/ })).toHaveCount(0);
  await expect(edit).toBeHidden();
  if (info.project.name === "desktop") {
    await first.hover();
    await expect(edit).toBeVisible();
  }
});

test("an every-second-week pattern shows its occurrences on the right dates", async ({ page, accounts }) => {
  const user = await accounts.create();
  await accounts.seed(user, async (convex, userId) => {
    const { job, base } = await seedJob(convex, userId);
    await convex.mutation(api.recurringShifts.insert, {
      ...base,
      row: { id: randomUUID(), job_id: job, start_time: "06:00", end_time: "10:00", repeat_interval_weeks: 1, selected_days: { "1": monday }, exclusions: [] },
    });
  });
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showCalendar(page);

  const expected = [monday, addDays(monday, 14), addDays(monday, 28)].filter((d) => d <= monthEnd);
  for (const date of expected) await expect(cell(page, date)).toHaveAttribute("aria-label", /1 shift, 06:00 to 10:00, 800 kr/);
  for (const date of [addDays(monday, 7), addDays(monday, 21)]) await expect(cell(page, date)).not.toHaveAttribute("aria-label", /shift/);

  await showList(page);
  await expect(page.getByTestId("schedule-list").getByTestId("shift-row")).toHaveCount(expected.length);
  await expect(page.getByTestId("schedule-list").getByTestId("shift-row").first().getByRole("button").first()).toHaveAttribute("aria-label", /Recurring Shift/);
});

test("a tip explains selecting until the first selection, and a tap on bare page clears it", async ({ page, accounts }, testInfo) => {
  const touch = testInfo.project.use.hasTouch;
  const user = await accounts.create();
  await seedShifts(accounts, user, [[monday, "09:00", "17:00"], [addDays(monday, 1), "09:00", "17:00"]]);
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showCalendar(page);

  await expect(page.getByTestId("selection-tip")).toBeVisible();
  await page.getByRole("button", { name: "Select or deselect" }).click();
  await expect(page.getByTestId("selection-tip")).toBeHidden();
  await cell(page, monday).click();
  await cell(page, addDays(monday, 1)).click();
  await expect(page.getByTestId("selection-bar")).toBeVisible();

  // Taps on the grid and the bar keep the selection; a tap on bare page drops it.
  await page.getByTestId("selection-bar").click({ position: { x: 2, y: 26 } });
  await expect(page.getByTestId("selection-bar")).toBeVisible();
  if (touch) {
    // A finger that scrolls from bare page is no tap.
    const header = (await page.getByTestId("month-header").boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.synthesizeScrollGesture", { x: header.x + 8, y: header.y + header.height / 2, yDistance: -200, gestureSourceType: "touch" });
    await expect(page.getByTestId("selection-bar")).toBeVisible();
  }
  const heading = page.getByRole("heading", { level: 1, name: "Schedule" });
  await (touch ? heading.tap() : heading.click());
  await expect(page.getByTestId("selection-bar")).toBeHidden();

  // Learned once: the tip stays away after a reload.
  await page.reload();
  await showCalendar(page);
  await expect(cell(page, monday)).toBeVisible();
  await expect(page.getByTestId("selection-tip")).toHaveCount(0);
});

test("the control slot follows what the screen is doing, and the next-shift card shows only when idle", async ({ page, accounts }) => {
  const user = await accounts.create();
  const other = today === monday ? addDays(monday, 1) : monday;
  await accounts.seed(user, async (convex, userId) => {
    const { job, base } = await seedJob(convex, userId);
    await convex.mutation(api.userShifts.insert, { ...base, row: shiftRow(job, other, "09:00", "17:00") });
    // Today is active the whole day, so the card shows at any hour.
    await convex.mutation(api.userShifts.insert, { ...base, row: shiftRow(job, today, "00:00", "23:59") });
  });
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showCalendar(page);
  const split = (page.viewportSize()?.width ?? 0) >= 1024;
  const earnings = page.getByRole("radio", { name: "Earnings" });
  const card = page.getByTestId("next-shift-card");
  const bar = page.getByTestId("selection-bar");

  await expect(earnings).toBeVisible();
  await expect(page.getByTestId("selection-tip")).toBeVisible();
  await expect(card).toHaveCount(0);
  await page.getByTestId("selection-tip").getByRole("button", { name: "Dismiss" }).click();
  await expect(card).toBeVisible();

  await page.getByRole("button", { name: "Select or deselect" }).click();
  await expect(bar).toContainText("Choose dates");
  await expect(card).toHaveCount(0);
  await expect(earnings).toHaveCount(0);

  await cell(page, other).click();
  for (const name of ["Edit", "Copy", "Move", "Details", "Delete"]) {
    const action = bar.getByRole("button", { name, exact: true });
    await expect(action).toHaveAttribute("title", name);
    expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await expect(bar).not.toContainText("selected");
  await expect(page.getByTestId("selection-announcement")).toHaveText("1 selected");
  const placed = (await bar.boundingBox())!;
  if (split) {
    const grid = (await page.getByTestId("calendar").boundingBox())!;
    expect(placed.y).toBeGreaterThanOrEqual(grid.y + grid.height);
  } else {
    expect(placed.y + placed.height).toBeLessThanOrEqual((await page.getByRole("button", { name: "Previous month" }).first().boundingBox())!.y);
  }
  await shot(page, "schedule", "single-selection");

  await page.keyboard.press("Escape");
  await expect(bar).toHaveCount(0);
  await expect(earnings).toBeVisible();
  await expect(card).toBeVisible();

  if (!split) {
    await page.getByRole("button", { name: "Show list" }).click();
    await expect(page.getByTestId("schedule-list")).toBeVisible();
    await expect(earnings).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Show calendar" })).toBeVisible();
  }
});

test("copy a shift to two dates", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedShifts(accounts, user, [[monday, "09:00", "17:00"]]);
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showCalendar(page);

  await page.getByRole("button", { name: "Select or deselect" }).click();
  await cell(page, monday).click();
  await expect(cell(page, monday)).toHaveAttribute("aria-pressed", "true");
  await shot(page, "schedule", "selection-bar");
  await page.getByTestId("selection-bar").getByRole("button", { name: "Copy" }).click();
  await expect(page.getByText("Choose dates")).toBeVisible();

  const [t1, t2] = [addDays(monday, 3), addDays(monday, 4)];
  await cell(page, monday).click();
  await expect(cell(page, monday)).not.toHaveAttribute("aria-pressed", "true");
  await cell(page, t1).click();
  await cell(page, t2).click();
  await expect(cell(page, t1)).toContainText("1,600");
  await expect(page.getByTestId("selection-bar")).toContainText("2 shifts");
  await shot(page, "schedule", "copy-mode");
  await page.getByTestId("selection-bar").getByRole("button", { name: "Copy" }).click();

  await expect.poll(() => liveShifts(accounts, user)).toEqual([`${monday} 09:00-17:00`, `${t1} 09:00-17:00`, `${t2} 09:00-17:00`].sort());
  await expect(page.getByTestId("selection-bar")).toBeHidden();
  await expect(cell(page, t2)).toHaveAttribute("aria-label", /1 shift/);
});

test("move a shift to another date", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedShifts(accounts, user, [[monday, "09:00", "17:00"]]);
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showCalendar(page);

  await page.getByRole("button", { name: "Select or deselect" }).click();
  await cell(page, monday).click();
  await page.getByTestId("selection-bar").getByRole("button", { name: "Move" }).click();
  await expect(page.getByText("Tap a date to move to")).toBeVisible();
  const target = addDays(monday, 2);
  await cell(page, target).click();

  await expect.poll(() => liveShifts(accounts, user)).toEqual([`${target} 09:00-17:00`]);
  await expect(cell(page, monday)).not.toHaveAttribute("aria-label", /shift/);
  await expect(cell(page, target)).toHaveAttribute("aria-label", /1 shift/);
});

test("a second tap while a move saves is ignored", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedShifts(accounts, user, [[monday, "09:00", "17:00"]]);
  // While `hold` is set, nothing the server sends reaches the tab, so the first move stays in flight.
  let hold = false;
  const held: (string | Buffer)[] = [];
  let release = () => {};
  await page.routeWebSocket(/\/api\/.*sync/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((message) => server.send(message));
    server.onMessage((message) => (hold ? held.push(message) : ws.send(message)));
    release = () => {
      hold = false;
      for (const message of held.splice(0)) ws.send(message);
    };
  });
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showCalendar(page);

  await page.getByRole("button", { name: "Select or deselect" }).click();
  await cell(page, monday).click();
  await page.getByTestId("selection-bar").getByRole("button", { name: "Move" }).click();
  await expect(page.getByText("Tap a date to move to")).toBeVisible();
  const [target, other] = [addDays(monday, 2), addDays(monday, 3)];
  hold = true;
  await cell(page, target).click();
  await cell(page, other).click();
  release();

  await expect.poll(() => liveShifts(accounts, user)).toEqual([`${target} 09:00-17:00`]);
  await expect(cell(page, target)).toHaveAttribute("aria-label", /1 shift/);
  // Give a second move, had one gone out, time to land before checking it didn't.
  await page.waitForTimeout(1000);
  expect(await liveShifts(accounts, user)).toEqual([`${target} 09:00-17:00`]);
  await expect(page.getByRole("region", { name: "Notifications" }).getByText("Shift moved")).toHaveCount(1);
});

test("delete two days: the stored shift is removed and the occurrence's date is excluded", async ({ page, accounts }) => {
  const user = await accounts.create();
  const stored = addDays(monday, 1);
  const patternId = randomUUID();
  await accounts.seed(user, async (convex, userId) => {
    const { job, base } = await seedJob(convex, userId);
    await convex.mutation(api.userShifts.insert, { ...base, row: shiftRow(job, stored, "09:00", "17:00") });
    await convex.mutation(api.recurringShifts.insert, {
      ...base,
      row: { id: patternId, job_id: job, start_time: "06:00", end_time: "10:00", repeat_interval_weeks: 1, selected_days: { "1": monday }, exclusions: [] },
    });
  });
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showCalendar(page);

  await page.getByRole("button", { name: "Select or deselect" }).click();
  await cell(page, monday).click();
  await cell(page, stored).click();
  await expect(page.getByTestId("selection-announcement")).toHaveText("2 selected");
  await page.getByTestId("selection-bar").getByRole("button", { name: "Delete" }).click();
  const alert = page.getByRole("alertdialog");
  await expect(alert).toContainText("Delete 2 shifts?");
  await expect(alert).toContainText("only removed on the selected dates");
  await alert.getByRole("button", { name: "Delete" }).click();

  await expect.poll(() => liveShifts(accounts, user)).toEqual([]);
  const state = () =>
    accounts.seed(user, async (convex) => {
      const pulled = (await convex.query(api.sync.pull, { table: "user_shifts", after: 0, payroll_revision: PAYROLL })) as { rows: Row[] };
      const patterns = (await convex.query(api.recurringShifts.list, { payroll_revision: PAYROLL })) as Row[];
      return { deleted: pulled.rows.filter((r) => r.shift_date === stored).map((r) => r.deleted_at), exclusions: patterns.find((p) => p.id === patternId)?.exclusions };
    });
  // The stored shift's delete and the pattern's exclusion are separate writes.
  await expect.poll(async () => (await state()).exclusions).toEqual([monday]);
  const { deleted } = await state();
  expect(deleted.length).toBe(1);
  expect(deleted[0]).toBeTruthy();
  await expect(cell(page, monday)).not.toHaveAttribute("aria-label", /shift/);
  await expect(cell(page, addDays(monday, 14))).toHaveAttribute("aria-label", /1 shift/);
});

test("an overlapping pair is marked and only one counts in the week total", async ({ page, accounts }) => {
  const user = await accounts.create();
  // Today's date gives the widest row: the Today chip, the struck amount and the label under it.
  await seedShifts(accounts, user, [[today, "09:00", "17:00"], [today, "12:00", "16:00"]]);
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showCalendar(page);
  await shot(page, "schedule", "conflict-grid");
  // Below the split breakpoint the toggle itself warns, as the iOS toolbar button does.
  const toggle = page.getByRole("button", { name: "Show list" });
  if (await toggle.isVisible()) await expect(toggle).toHaveAccessibleName(/Conflict/);
  await showList(page);

  const rows = page.getByTestId("schedule-list").getByTestId("shift-row");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toHaveAttribute("data-conflict", "true");
  await expect(rows.nth(1)).toHaveAttribute("data-conflict", "true");
  await expect(rows.nth(0).getByRole("button").first()).toHaveAttribute("aria-label", /Conflict/);
  // The lower-paid shift (4 h) counts, the 8 h one is left out.
  await expect(page.getByTestId("shift-pay").nth(0)).toHaveText("1,600 kr");
  await expect(rows.nth(0)).toContainText("Not included in total");
  await expectRowFits(rows.nth(0));
  await expect(rows.nth(1)).not.toContainText("Not included in total");
  await expect(weekTotal(page)).toHaveText("800 kr");
  await shot(page, "schedule", "conflict");

  // The narrowest two-pane width, where the list shares the page with the calendar.
  await page.setViewportSize({ width: 1024, height: 900 });
  await expect(page.getByTestId("calendar")).toBeVisible();
  await expectRowFits(rows.nth(0));
  await shot(page, "schedule", "conflict-split");
});

test("a horizontal drag over the calendar steps the month", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedShifts(accounts, user, [[monday, "09:00", "17:00"]]);
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showCalendar(page);

  const nextFirst = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 1)).toISOString().slice(0, 10);
  const inMonth = (date: string) => page.locator(`[data-date="${date}"]:not([aria-hidden])`);
  await expect(inMonth(nextFirst)).toHaveCount(0);
  const box = (await page.getByTestId("calendar").boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width - 20, y);
  await page.mouse.down();
  await page.mouse.move(box.x + 20, y, { steps: 6 });
  await page.mouse.up();
  await expect(inMonth(nextFirst)).toHaveCount(1);
});

test("an empty day opens Add with that date", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedShifts(accounts, user, [[monday, "09:00", "17:00"]]);
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showCalendar(page);

  await cell(page, addDays(monday, 3)).click();
  await expect(page).toHaveURL(/\/add$/);
});

test.describe("links from a push", () => {
  // Two months ahead, so the screen never opens on it by itself.
  const target = addDays(monthEnd, 40);

  test("a shift reminder opens the shift's month with the day lit, once", async ({ page, accounts }) => {
    const user = await accounts.create();
    const { job, base } = await seedShifts(accounts, user, []);
    const shift = shiftRow(job, target, "06:00", "14:00");
    await accounts.seed(user, (convex) => convex.mutation(api.userShifts.insert, { ...base, row: shift }));
    await accounts.signIn(page, user);
    await page.goto(`/schedule?dates=${target}&shiftIds=${shift.id}&action=highlight`);
    await showCalendar(page);

    await expect(cell(page, target)).toHaveAttribute("aria-label", /1 shift, 06:00 to 14:00/);
    await expect(cell(page, target)).toHaveAttribute("data-new", "true");
    // The link is spent, so a reload shows the month it was left on.
    await expect(page).toHaveURL(/\/schedule$/);
    await shot(page, "schedule", "push-link");
  });

  test("a link without highlight opens the shift", async ({ page, accounts }) => {
    const user = await accounts.create();
    await seedShifts(accounts, user, [[target, "06:00", "14:00"]]);
    await accounts.signIn(page, user);
    await page.goto(`/schedule?dates=${target}`);
    const details = page.getByRole("dialog", { name: "Shift Details" });
    await expect(details).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(details).toBeHidden();
    await expect(page).toHaveURL(/\/schedule$/);

    // A second reminder for the same shift carries the same link. public/sw.js posts it to the open tab.
    await page.evaluate((url) => navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "tidex:navigate", url } })), `/schedule?dates=${target}`);
    await expect(details).toBeVisible();
  });

  test("a link naming only a shift opens it in its month, and lights only that shift", async ({ page, accounts }) => {
    const user = await accounts.create();
    const { job, base } = await seedShifts(accounts, user, []);
    const shift = shiftRow(job, target, "06:00", "14:00");
    const other = shiftRow(job, target, "18:00", "22:00");
    await accounts.seed(user, async (convex) => {
      for (const row of [shift, other]) await convex.mutation(api.userShifts.insert, { ...base, row });
    });
    await accounts.signIn(page, user);
    await page.goto(`/schedule?shiftIds=${shift.id}`);
    const details = page.getByRole("dialog", { name: "Shift Details" });
    await expect(details).toContainText("06:00");
    await page.keyboard.press("Escape");
    await expect(details).toBeHidden();
    await expect(page).toHaveURL(/\/schedule$/);

    await page.goto(`/schedule?shiftIds=${shift.id}&action=highlight`);
    await showList(page);
    const lit = page.locator("li[data-new]");
    await expect(lit).toHaveCount(1);
    await expect(lit).toContainText("06:00");
  });
});

type DetailRow = {
  id: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  note?: string;
  custom_pause_windows?: unknown;
  custom_supplements?: unknown;
};
type PatternRow = { id: string; exclusions?: string[]; end_condition?: unknown; date_specific_notes?: Record<string, string> };
type EventRow = { id: string; note: string; notification_minutes_array?: number[] };

const rows = <T>(accounts: Accounts, user: TestUser, query: "userShifts" | "recurringShifts" | "events") =>
  accounts.seed(user, async (convex) => (await convex.query(api[query].list, { payroll_revision: PAYROLL })) as T[]);

/** Opens a shift's details from its list row, matched by the row's accessible name. */
async function openShift(page: Page, name: RegExp) {
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByTestId("shift-row").getByRole("button", { name }).first().click();
  const dialog = page.getByRole("dialog", { name: "Shift Details" });
  await expect(dialog).toBeVisible();
  await settled(dialog);
  return dialog;
}

const longDay = (date: string) => new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

test("edit a shift's time and note, then its pause windows and supplements", async ({ page, accounts }) => {
  const user = await accounts.create();
  const date = addDays(monday, 1);
  await accounts.seed(user, async (convex, userId) => {
    const { job, base } = await seedJob(convex, userId, { breaks: true });
    await convex.mutation(api.userShifts.insert, { ...base, row: { id: randomUUID(), job_id: job, shift_date: date, start_time: "10:00", end_time: "18:00" } });
  });
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showList(page);

  let dialog = await openShift(page, new RegExp(longDay(date)));
  await expect(dialog.getByTestId("shift-details-header")).toContainText("1,500 kr");
  await expect(dialog.getByTestId("shift-details-header")).toContainText("7.50 hours");
  await shot(page, "schedule", "shift-details");

  await dialog.getByRole("button", { name: "Edit", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Edit Shift" });
  await expect(dialog).toBeVisible();
  const save = dialog.getByRole("button", { name: "Save" });
  await expect(save).toBeDisabled();
  await dialog.getByRole("textbox", { name: "End" }).fill("2000");
  await dialog.getByPlaceholder("Add a private note").fill("Inventory night");
  await shot(page, "schedule", "shift-edit");
  await save.click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await rows<DetailRow>(accounts, user, "userShifts")).map((s) => `${s.shift_date} ${s.start_time}-${s.end_time} ${s.note}`)).toEqual([
    `${date} 10:00-20:00 Inventory night`,
  ]);

  dialog = await openShift(page, new RegExp(longDay(date)));
  await expect(dialog.getByTestId("shift-details-header")).toContainText("1,900 kr");
  await expect(dialog).toContainText("Inventory night");
  await dialog.getByRole("button", { name: /^Break/ }).click();
  const pauses = page.getByRole("dialog", { name: "Break deduction" });
  await settled(pauses);
  await pauses.getByRole("button", { name: "Add pause window" }).click();
  await expect(pauses.getByTestId("pause-window")).toHaveCount(1);
  await pauses.getByRole("button", { name: "Save" }).click();
  await expect.poll(async () => (await rows<DetailRow>(accounts, user, "userShifts"))[0]?.custom_pause_windows).toEqual({ windows: [{ start: "10:00", end: "10:30" }] });

  dialog = await openShift(page, new RegExp(longDay(date)));
  await expect(dialog.getByRole("button", { name: /^Break/ })).toContainText("10:00 – 10:30");
  await dialog.getByRole("button", { name: "Supplements" }).click();
  const supplements = page.getByRole("dialog", { name: "Shift Supplements" });
  await settled(supplements);
  await supplements.getByRole("button", { name: "Add supplement" }).click();
  const rule = page.getByRole("dialog", { name: "Add supplement" });
  await settled(rule);
  await rule.getByLabel("Value").fill("50");
  await shot(page, "schedule", "supplement-rule");
  await rule.getByRole("button", { name: "Save" }).click();
  await expect(supplements.getByTestId("supplement-rule")).toHaveCount(1);
  await shot(page, "schedule", "supplements-editor");
  await supplements.getByRole("button", { name: "Save" }).click();
  await expect
    .poll(async () => (await rows<DetailRow>(accounts, user, "userShifts"))[0]?.custom_supplements)
    .toMatchObject({ rules: [{ from: "21:00", to: "06:00", rate: 50, isCustom: true }] });

  dialog = await openShift(page, new RegExp(longDay(date)));
  await dialog.getByRole("button", { name: "Supplements" }).click();
  await settled(supplements);
  await supplements.getByRole("button", { name: "Reset to standard" }).click();
  await supplements.getByRole("button", { name: "Save" }).click();
  await expect.poll(async () => (await rows<DetailRow>(accounts, user, "userShifts"))[0]?.custom_supplements ?? null).toBeNull();
});

test("a recurring occurrence: edit converts it, exclude one date, stop after a date, open the pattern", async ({ page, accounts }) => {
  const user = await accounts.create();
  const pattern = randomUUID();
  await accounts.seed(user, async (convex, userId) => {
    const { job, base } = await seedJob(convex, userId, { breaks: true });
    await convex.mutation(api.recurringShifts.insert, {
      ...base,
      row: { id: pattern, job_id: job, start_time: "08:00", end_time: "16:00", repeat_interval_weeks: 0, selected_days: { "1": monday }, exclusions: [] },
    });
  });
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showList(page);

  const second = addDays(monday, 7);
  let dialog = await openShift(page, new RegExp(longDay(second)));
  await expect(dialog).toContainText("Recurring Shift");
  await dialog.getByRole("button", { name: "Edit", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Edit Shift" });
  await expect(dialog).toContainText("Changes will create a new shift");
  await dialog.getByRole("textbox", { name: "Start" }).fill("0900");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await rows<DetailRow>(accounts, user, "userShifts")).map((s) => `${s.shift_date} ${s.start_time}-${s.end_time}`)).toEqual([`${second} 09:00-16:00`]);
  await expect.poll(async () => (await rows<PatternRow>(accounts, user, "recurringShifts"))[0]?.exclusions).toEqual([second]);

  const third = addDays(monday, 14);
  dialog = await openShift(page, new RegExp(longDay(third)));
  await dialog.getByRole("button", { name: "Exclude This Date" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Exclude This Date" }).click();
  await expect.poll(async () => (await rows<PatternRow>(accounts, user, "recurringShifts"))[0]?.exclusions).toEqual([second, third]);

  dialog = await openShift(page, new RegExp(longDay(monday)));
  await dialog.getByRole("button", { name: "Stop this recurring shift after this date" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Stop this recurring shift after this date" }).click();
  await expect.poll(async () => (await rows<PatternRow>(accounts, user, "recurringShifts"))[0]?.end_condition).toEqual({ type: "end_date", date: monday });
  await expect(page.getByTestId("shift-row").getByRole("button", { name: new RegExp(longDay(third)) })).toHaveCount(0);

  dialog = await openShift(page, new RegExp(longDay(monday)));
  await dialog.getByRole("button", { name: "Manage recurring shifts" }).click();
  await expect(page.getByRole("dialog", { name: "Edit Recurring Shift" })).toBeVisible();
});

test("add a reminder and edit the note from an event's details", async ({ page, accounts }) => {
  const user = await accounts.create();
  const date = addDays(today, 1) <= monthEnd ? addDays(today, 1) : today;
  await accounts.seed(user, async (convex, userId) => {
    const { base } = await seedJob(convex, userId, { breaks: true });
    await convex.mutation(api.events.insert, {
      ...base,
      row: { id: randomUUID(), note: "Dentist", is_all_day: false, start_date: date, end_date: date, start_time: "22:00", end_time: "23:00" },
    });
  });
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showList(page);
  await page.getByTestId("event-row").getByRole("button").first().click();
  const dialog = page.getByRole("dialog", { name: "Event" });
  await settled(dialog);
  await expect(dialog).toContainText("Dentist");
  await dialog.getByRole("button", { name: "Add reminder" }).click();
  const picker = page.getByRole("dialog", { name: "Add Time" });
  await settled(picker);
  await picker.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByTestId("reminder-row")).toHaveText("1 hour before");
  await expect.poll(async () => (await rows<EventRow>(accounts, user, "events"))[0]?.notification_minutes_array).toEqual([60]);
  await shot(page, "schedule", "event-details");
  // Taking the reminder off again in the same sheet saves too.
  await dialog.getByTestId("reminder-row").click();
  const edit = page.getByRole("dialog", { name: "Edit Time" });
  await settled(edit);
  await edit.getByRole("button", { name: "Delete" }).click();
  await expect(edit).toBeHidden();
  await expect(dialog.getByTestId("reminder-row")).toHaveCount(0);
  await expect.poll(async () => (await rows<EventRow>(accounts, user, "events"))[0]?.notification_minutes_array ?? null).toBeNull();
  await dialog.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByRole("textbox").first().fill("Dentist, bring forms");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await rows<EventRow>(accounts, user, "events")).map((e) => e.note)).toEqual(["Dentist, bring forms"]);
});


test("a reminder set just before another event opens saves to its own event", async ({ page, accounts }) => {
  const user = await accounts.create();
  const date = addDays(today, 1) <= monthEnd ? addDays(today, 1) : today;
  await accounts.seed(user, async (convex, userId) => {
    const { base } = await seedJob(convex, userId, { breaks: true });
    const event = (note: string, start: string, end: string) => ({ id: randomUUID(), note, is_all_day: false, start_date: date, end_date: date, start_time: start, end_time: end });
    await convex.mutation(api.events.insert, { ...base, row: event("Dentist", "22:00", "22:30") });
    await convex.mutation(api.events.insert, { ...base, row: event("Gym", "23:00", "23:30") });
  });
  await page.clock.install();
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showList(page);
  const dialog = page.getByRole("dialog", { name: "Event" });
  await page.getByTestId("event-row").filter({ hasText: "Dentist" }).getByRole("button").first().click();
  await settled(dialog);
  await dialog.getByRole("button", { name: "Add reminder" }).click();
  const picker = page.getByRole("dialog", { name: "Add Time" });
  await settled(picker);
  // A reminder saves a moment after it changes. Stopping the page's clock holds that save until
  // the sheet has closed and opened the next event.
  await page.clock.pauseAt(Date.now() + 1_000);
  await picker.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByTestId("reminder-row")).toHaveText("1 hour before");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.getByTestId("event-row").filter({ hasText: "Gym" }).getByRole("button").first().click();
  await expect(dialog).toContainText("Gym");
  await page.clock.resume();
  const saved = async () =>
    (await rows<EventRow>(accounts, user, "events")).map((e) => [e.note, e.notification_minutes_array ?? null]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  await expect.poll(saved).toEqual([["Dentist", [60]], ["Gym", null]]);
  await expect(dialog).toContainText("Gym");
});

test("a reminder put back in Edit before its autosave runs stays off", async ({ page, accounts }) => {
  const user = await accounts.create();
  const date = addDays(today, 1) <= monthEnd ? addDays(today, 1) : today;
  await accounts.seed(user, async (convex, userId) => {
    const { base } = await seedJob(convex, userId, { breaks: true });
    await convex.mutation(api.events.insert, {
      ...base,
      row: { id: randomUUID(), note: "Dentist", is_all_day: false, start_date: date, end_date: date, start_time: "22:00", end_time: "23:00" },
    });
  });
  // Holds the 300 ms timers the page starts while `hold` is on, which is the reminder's
  // autosave, so it waits for the test. Pausing the clock would also stop the sheets' animations.
  await page.addInitScript(() => {
    const w = window as unknown as { hold: boolean; held: Map<number, () => void>; fireHeld: () => void };
    const start = window.setTimeout.bind(window);
    const stop = window.clearTimeout.bind(window);
    let next = 1e9;
    w.hold = false;
    w.held = new Map();
    w.fireHeld = () => {
      const due = [...w.held.values()];
      w.held.clear();
      for (const run of due) run();
    };
    window.setTimeout = ((handler: TimerHandler, ms?: number, ...rest: unknown[]) => {
      if (!w.hold || ms !== 300 || typeof handler !== "function") return start(handler, ms, ...rest);
      const id = next++;
      w.held.set(id, () => (handler as (...a: unknown[]) => void)(...rest));
      return id;
    }) as typeof window.setTimeout;
    window.clearTimeout = ((id?: number) => {
      if (id !== undefined && w.held.delete(id)) return;
      stop(id);
    }) as typeof window.clearTimeout;
  });
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showList(page);
  await page.getByTestId("event-row").getByRole("button").first().click();
  const dialog = page.getByRole("dialog", { name: "Event" });
  await settled(dialog);
  await dialog.getByRole("button", { name: "Add reminder" }).click();
  const picker = page.getByRole("dialog", { name: "Add Time" });
  await settled(picker);
  await page.evaluate(() => ((window as unknown as { hold: boolean }).hold = true));
  await picker.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByTestId("reminder-row")).toHaveText("1 hour before");
  await page.evaluate(() => ((window as unknown as { hold: boolean }).hold = false));
  // Waits for the picker to finish closing. settled(dialog) can't wait here: on a phone the
  // event's sheet grows under the picker and restarts its slide, which rejects the animation
  // settled() waited on.
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await dialog.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByTestId("reminder-row").click();
  const edit = page.getByRole("dialog", { name: "Edit Time" });
  await settled(edit);
  await edit.getByRole("button", { name: "Delete" }).click();
  await expect(edit).toBeHidden();
  await expect(dialog.getByTestId("reminder-row")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  // A save Edit failed to drop would run now and write the reminder back.
  await page.evaluate(() => (window as unknown as { fireHeld: () => void }).fireHeld());
  await page.waitForTimeout(2_000);
  expect((await rows<EventRow>(accounts, user, "events"))[0]?.notification_minutes_array ?? null).toBeNull();
});


const longMonth = (date: string) => new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

test("a job without a wage shows the work-setup placeholder on Schedule and Add", async ({ page, accounts }) => {
  const user = await accounts.create();
  await accounts.seed(user, async (convex, userId) => {
    await convex.mutation(api.jobs.insert, { expected_user_id: userId, payroll_revision: PAYROLL, row: { id: randomUUID(), name: "Harbor Cafe", color: "#3B82F6", is_default: true, sort_order: 0, currency: "kr" } });
  });
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await expect(page.getByRole("heading", { name: "Add a job to see your pay" })).toBeVisible();
  await expect(page.getByTestId("calendar")).toHaveCount(0);
  await shot(page, "schedule", "work-setup-placeholder");
  await page.goto("/add");
  await expect(page.getByRole("heading", { name: "Add a job to see your pay" })).toBeVisible();
  await shot(page, "add", "work-setup-placeholder");
  // The job is there but has no wage, so the button sets up its pay rather than adding another.
  await page.getByRole("button", { name: "Add a job" }).click();
  await expect(page.getByRole("dialog", { name: "Set up your job" })).toContainText("Harbor Cafe");
});

test("a month in two currencies lists the other one from the header", async ({ page, accounts }) => {
  const user = await accounts.create();
  await accounts.seed(user, async (convex, userId) => {
    const { job, base } = await seedJob(convex, userId);
    const abroad = randomUUID();
    await convex.mutation(api.jobs.insert, { ...base, row: { id: abroad, name: "Night Library", color: "#EF4444", sort_order: 1, currency: "$" } });
    await convex.mutation(api.wageSnapshots.insert, {
      ...base,
      row: { id: randomUUID(), job_id: abroad, hourly_wage: 20, supplements: { rules: [] }, overtime: { enabled: false, weeklyThresholdHours: 40, rules: [] }, tax_enabled: false, break_enabled: false },
    });
    await convex.mutation(api.userShifts.insert, { ...base, row: shiftRow(job, monday, "09:00", "17:00") });
    await convex.mutation(api.userShifts.insert, { ...base, row: shiftRow(abroad, addDays(monday, 1), "09:00", "17:00") });
  });
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showCalendar(page);

  // A screen reader hears the workplace by name, since the colours say nothing.
  await expect(cell(page, monday)).toHaveAttribute("aria-label", /1 shift, 09:00 to 17:00, 1,600 kr, Job: Harbor Cafe/);

  await page.getByTestId("month-header").click();
  const breakdown = page.getByTestId("currency-breakdown");
  await expect(breakdown).toContainText("Night Library");
  await expect(breakdown).toContainText("$160");
  await shot(page, "schedule", "currency-breakdown");
});

test("the calendar header totals the month, a selection and a copy", async ({ page, accounts }) => {
  const user = await accounts.create();
  const [d1, d2, d3] = [monday, addDays(monday, 1), addDays(monday, 2)];
  await accounts.seed(user, async (convex, userId) => {
    const { job, base } = await seedJob(convex, userId, { tax: true });
    for (const date of [d1, d2, d3]) await convex.mutation(api.userShifts.insert, { ...base, row: shiftRow(job, date, "09:00", "17:00") });
  });
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showCalendar(page);

  const header = page.getByTestId("month-header");
  const amount = (value: string) => header.locator(`[aria-label="${value}"]`);
  await expect(amount("3,360 kr")).toBeVisible();
  await expect(header.getByTestId("month-header-secondary")).toContainText("before tax");
  await expect(header.getByTestId("month-header-secondary").locator('[aria-label="4,800 kr"]')).toBeVisible();
  await shot(page, "schedule", "month-header");

  await page.getByRole("button", { name: "Select or deselect" }).click();
  await cell(page, d1).click();
  await cell(page, d2).click();
  await expect(header.getByTestId("month-header-secondary")).toContainText("(2)");
  await expect(header.getByTestId("month-header-secondary").locator('[aria-label="2,240 kr"]')).toBeVisible();
  await expect(amount("3,360 kr")).toBeVisible();
  await shot(page, "schedule", "month-header-selection");

  // Copy one shift to a day in the same month: the header adds the copy's pay.
  const target = addDays(monday, 7) <= monthEnd ? addDays(monday, 7) : addDays(monday, 3);
  await cell(page, d2).click();
  await page.getByTestId("selection-bar").getByRole("button", { name: "Copy" }).click();
  await cell(page, target).click();
  await expect(header.getByTestId("month-header-secondary")).toContainText("after tax");
  await expect(header.getByTestId("month-header-secondary").locator('[aria-label="1,120 kr"]')).toBeVisible();
  await expect(amount("4,480 kr")).toBeVisible();
  await shot(page, "schedule", "month-header-copy");
  await page.getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("radio", { name: "Earnings" }).click();
  await expect(cell(page, d1)).toContainText("1,120");
  await expect(cell(page, d1)).toContainText("1,600");

  // The list's week total is after tax, like its rows.
  await showList(page);
  await expect(page.getByTestId("schedule-list").getByTestId("shift-pay").first()).toHaveText("1,120 kr");
  await expect(weekTotal(page)).toHaveText("3,360 kr");
  await shot(page, "schedule", "list-week-after-tax");
});

test("a day is a rounded tile with its number top trailing, today's badge in the corner and times that fill it", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedShifts(accounts, user, [[today, "09:00", "17:00"]]);
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showCalendar(page);

  const box = async (locator: Locator) => (await locator.boundingBox())!;
  const tile = await box(cell(page, today));
  expect(tile.height / tile.width, "cells are 1:1.08, as on iOS").toBeCloseTo(1.08, 1);
  await expect(cell(page, today)).toHaveCSS("border-top-left-radius", "8px");

  // The week's neighbour in the same row: Sunday has none after it.
  const neighbour = await box(cell(page, addDays(today, new Date(`${today}T00:00:00Z`).getUTCDay() === 0 ? -1 : 1)));
  const gap = neighbour.x > tile.x ? neighbour.x - (tile.x + tile.width) : tile.x - (neighbour.x + neighbour.width);
  expect(gap, "tiles are 4 px apart").toBeCloseTo(4, 0);

  const number = cell(page, today).locator(".cal-day");
  const numberBox = await box(number);
  expect(tile.x + tile.width - (numberBox.x + numberBox.width), "the day number sits 2 px from the trailing edge").toBeCloseTo(2, 0);
  expect(numberBox.y - tile.y, "and 1 px from the top").toBeCloseTo(1, 0);
  const badge = await number.evaluate((el) => {
    const style = getComputedStyle(el, "::before");
    return { background: style.backgroundColor, radii: [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius] };
  });
  expect(badge.background).toBe("rgb(37, 99, 235)");
  expect(badge.radii, "rounded at the top trailing and bottom leading corners only").toEqual(["0px", "8px", "0px", "8px"]);

  const [first, second] = await cell(page, today).locator(".cal-metric").all();
  const size = (line: Locator) => line.evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
  // metricFontSize: 40% of the width inside the 4 px insets, or 90% of a line's share of the height under the 18 px top row, and no wider than the five characters allow.
  const expected = Math.max(9, Math.min((tile.width - 8) * 0.4, ((tile.height - 18 + 3) / 2) * 0.9, (tile.width - 8) / (4 * 0.62 + 0.3)));
  expect(await size(first!)).toBeCloseTo(expected, 0);
  expect(await size(second!)).toBeCloseTo(expected, 0);
  const lines = await box(first!);
  expect(lines.x).toBeGreaterThanOrEqual(tile.x);
  expect(lines.x + lines.width).toBeLessThanOrEqual(tile.x + tile.width);
  const outside = page.locator('[data-date][aria-hidden="true"]').first();
  // Only the tile fades, so the text keeps its contrast.
  await expect(outside).toHaveCSS("opacity", "1");
  await expect(outside.locator(":scope > span[aria-hidden]").first()).toHaveCSS("opacity", "0.4");
});

test("workplace colours, event bars and the next-shift card show on the calendar", async ({ page, accounts }) => {
  const user = await accounts.create();
  const [d1, d2] = [monday, addDays(monday, 1)];
  await accounts.seed(user, async (convex, userId) => {
    const { job, base } = await seedJob(convex, userId);
    const night = randomUUID();
    await convex.mutation(api.jobs.insert, { ...base, row: { id: night, name: "Night Library", color: "#EF4444", is_default: false, sort_order: 1, currency: "kr" } });
    await convex.mutation(api.wageSnapshots.insert, { ...base, row: { id: randomUUID(), job_id: night, hourly_wage: 300, supplements: { rules: [] }, overtime: { enabled: false, weeklyThresholdHours: 40, rules: [] }, tax_enabled: false, break_enabled: false } });
    await convex.mutation(api.userShifts.insert, { ...base, row: shiftRow(night, d1, "09:00", "17:00") });
    await convex.mutation(api.userShifts.insert, { ...base, row: shiftRow(job, d2, "09:00", "17:00") });
    // Today is active the whole day, so the card shows the same state at any hour.
    await convex.mutation(api.userShifts.insert, { ...base, row: shiftRow(job, today, "00:00", "23:59") });
    for (const note of ["Dentist", "Gym"]) {
      await convex.mutation(api.events.insert, { ...base, row: { id: randomUUID(), note, is_all_day: true, start_date: d1, end_date: d1 } });
    }
  });
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showCalendar(page);

  // Each workplace colour is moved toward the text colour until it reads on the white tile, so its hue stays and its strength does not.
  const rgb = (date: string) => cell(page, date).locator(".cal-metric").first().evaluate((el) => getComputedStyle(el).color.match(/\d+/g)!.map(Number));
  const [red, green, blue] = await rgb(d1);
  expect(red! > green! && red! > blue!, "the Night Library shift is red").toBe(true);
  const [r2, , b2] = await rgb(d2);
  expect(b2! > r2!, "the Harbor Cafe shift is blue").toBe(true);
  await expect(cell(page, d1).getByTestId("event-bar").locator("span")).toHaveCount(2);

  // The tip stands in for the card until it is dismissed.
  await expect(page.getByTestId("next-shift-card")).toHaveCount(0);
  await page.getByTestId("selection-tip").getByRole("button", { name: "Dismiss" }).click();
  const card = page.getByTestId("next-shift-card");
  await expect(card).toContainText("Active now");
  await expect(card).toContainText("00:00–23:59");
  await shot(page, "schedule", "next-shift-card");
  await card.click();
  await expect(page.getByRole("dialog", { name: "Shift Details" })).toBeVisible();
  await page.keyboard.press("Escape");

  await showList(page);
  await expect(page.getByTestId("next-shift-countdown")).toHaveText("In progress");
  // Filter chips carry the job's colour.
  await expect(page.getByRole("button", { name: "Night Library", exact: true })).toHaveCSS("background-color", "rgb(239, 68, 68)");
});

test("the next-shift countdown keeps its line count as it ticks", async ({ page, accounts }, info) => {
  test.skip(info.project.name !== "phone", "The card is narrowed to 320 px, where the countdown wraps, at every width.");
  const user = await accounts.create();
  await accounts.seed(user, async (convex, userId) => {
    const { job, base } = await seedJob(convex, userId);
    await convex.mutation(api.userShifts.insert, { ...base, row: shiftRow(job, today, "22:00", "23:30") });
  });
  // 7 h 0 min 5 s before the start reads "In 7h 5sec", ten seconds later "In 6h 59min 55sec".
  const offset = new Intl.DateTimeFormat("en", { timeZone: "Europe/Oslo", timeZoneName: "longOffset" })
    .formatToParts(new Date(`${today}T12:00:00Z`))
    .find((part) => part.type === "timeZoneName")!
    .value.replace("GMT", "");
  const start = new Date(`${today}T14:59:55${offset || "Z"}`).getTime();
  await page.clock.install({ time: start - 60_000 });
  await page.setViewportSize({ width: 320, height: 780 });
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showCalendar(page);
  await page.getByTestId("selection-tip").getByRole("button", { name: "Dismiss" }).click();
  await page.clock.pauseAt(start);

  const status = page.getByTestId("next-shift-status");
  await expect(status).toHaveText(/^In 7h ?5sec$/);
  const short = (await status.boundingBox())!.height;
  await page.clock.runFor(10_000);
  await expect(status).toHaveText(/^In 6h 59min ?55sec$/);
  const long = (await status.boundingBox())!.height;
  expect(long, "the widest countdown needs two lines here").toBeGreaterThan(30);
  expect(short, "the short countdown keeps the same two lines").toBe(long);
});

test("a day with a shift and an event opens the day sheet", async ({ page, accounts }) => {
  const user = await accounts.create();
  await accounts.seed(user, async (convex, userId) => {
    const { job, base } = await seedJob(convex, userId);
    await convex.mutation(api.userShifts.insert, { ...base, row: shiftRow(job, monday, "09:00", "17:00") });
    await convex.mutation(api.events.insert, { ...base, row: { id: randomUUID(), note: "Dentist", is_all_day: true, start_date: monday, end_date: monday } });
  });
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showCalendar(page);
  await cell(page, monday).click();
  const sheet = page.getByRole("dialog");
  await settled(sheet);
  await expect(sheet.getByTestId("shift-row")).toHaveCount(1);
  await expect(sheet.getByTestId("event-row")).toHaveCount(1);
});

test("an empty past month and an empty future month each say so", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedShifts(accounts, user, [[monday, "09:00", "17:00"]]);
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showList(page);

  await page.getByRole("button", { name: "Previous month" }).last().click();
  const past = addDays(`${today.slice(0, 7)}-01`, -1);
  await expect(page.getByRole("heading", { name: "No shifts" })).toBeVisible();
  await expect(page.getByText(`You had no recorded shifts in ${longMonth(past).toLowerCase()}.`)).toBeVisible();
  await shot(page, "schedule", "empty-past-month");

  await page.getByRole("button", { name: "Next month" }).last().click();
  await page.getByRole("button", { name: "Next month" }).last().click();
  const future = addDays(monthEnd, 1);
  await expect(page.getByRole("heading", { name: `No shifts in ${longMonth(future)}` })).toBeVisible();
  await expect(page.getByText("You can plan shifts ahead, or set up recurring shifts.")).toBeVisible();
  await shot(page, "schedule", "empty-future-month");
});

test("a user with no shifts sees the first-shift prompt under the calendar", async ({ page, accounts }) => {
  const user = await accounts.create();
  await accounts.seed(user, async (convex, userId) => {
    await seedJob(convex, userId);
  });
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showCalendar(page);
  await expect(page.getByRole("heading", { name: "Add your first shift" })).toBeVisible();
  await expect(page.getByTestId("next-shift-card")).toHaveCount(0);
  await shot(page, "schedule", "first-shift-prompt");
});

test("the list opens on the first conflict, else today", async ({ page, accounts }) => {
  const user = await accounts.create();
  const first = `${today.slice(0, 7)}-01`;
  const days = Array.from({ length: 12 }, (_, i) => addDays(first, i));
  await accounts.seed(user, async (convex, userId) => {
    const { job, base } = await seedJob(convex, userId);
    for (const date of days) await convex.mutation(api.userShifts.insert, { ...base, row: shiftRow(job, date, "09:00", "13:00") });
    for (const [start, end] of [["10:00", "14:00"], ["12:00", "16:00"]] as const) {
      await convex.mutation(api.userShifts.insert, { ...base, row: shiftRow(job, monthEnd, start, end) });
    }
  });
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showList(page);
  const conflict = page.getByTestId("schedule-list").locator("[data-conflict]").first();
  await expect(conflict).toBeInViewport();
  if ((page.viewportSize()?.width ?? 0) >= 1024) {
    // Beside the calendar the list scrolls in its own pane, so the title stays on screen.
    const pane = page.getByRole("region", { name: "Show list" });
    await expect.poll(() => pane.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await expect(page.getByRole("heading", { level: 1, name: "Schedule" })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  } else {
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  }
  await shot(page, "schedule", "list-scrolled-to-conflict");
});

test("a month paged to in the list starts at its first week", async ({ page, accounts }) => {
  const user = await accounts.create();
  const next = addDays(monthEnd, 1);
  const month = (start: string) => Array.from({ length: 25 }, (_, i): [string, string, string] => [addDays(start, i), "09:00", "13:00"]);
  await seedShifts(accounts, user, [...month(`${today.slice(0, 7)}-01`), ...month(next)]);
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showList(page);
  const firstRow = page.getByTestId("schedule-list").locator("li").first();
  await page.getByTestId("schedule-list").hover();
  await page.mouse.wheel(0, 4000);
  await expect(firstRow).not.toBeInViewport();
  // The wheel scrolls smoothly; paging mid-scroll would leave the rest of it to land after.
  let previous = "";
  await expect
    .poll(async () => {
      const box = JSON.stringify(await firstRow.boundingBox());
      const still = box === previous;
      previous = box;
      return still;
    }, { intervals: [200] })
    .toBe(true);

  await page.getByRole("button", { name: "Next month" }).last().click();
  const firstDay = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(`${next}T00:00:00Z`));
  await expect(page.getByTestId("schedule-list").getByRole("button", { name: new RegExp(`^${firstDay},`) })).toBeInViewport();
});

test("a shift edited offline says it isn't saved yet, and saves when the connection is back", async ({ page, accounts, context }) => {
  const user = await accounts.create();
  const date = addDays(monday, 2);
  await seedShifts(accounts, user, [[date, "16:00", "22:00"]]);
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showCalendar(page);
  await cell(page, date).click();
  const sheet = page.getByRole("dialog", { name: "Shift Details" });
  await settled(sheet);
  await sheet.getByRole("button", { name: "Edit" }).click();
  const editor = page.getByRole("dialog", { name: "Edit Shift" });
  await settled(editor);
  await editor.getByRole("textbox", { name: "End" }).fill("23");
  // The hour alone is a whole time, so Save doesn't wait for the field to lose focus.
  const save = editor.getByRole("button", { name: "Save" });
  await expect(save).toBeEnabled();

  await page.waitForLoadState("networkidle");
  await context.setOffline(true);
  await save.click();
  const notice = page.locator('[data-slot="toast"]', { hasText: "Not saved yet" });
  await expect(notice).toBeVisible();
  await expect(page.getByTestId("sync-pill")).toHaveCount(0);
  await shot(page, "schedule", "offline-unsaved");
  // Closing the tab now would lose the change, so the browser asks first.
  const asks = () => page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
  expect(await asks()).toBe(true);

  await context.setOffline(false);
  await expect(editor).toBeHidden();
  await expect(notice).toBeHidden();
  await expect(cell(page, date)).toHaveAttribute("aria-label", /16:00 to 23:00/);
  expect(await liveShifts(accounts, user)).toEqual([`${date} 16:00-23:00`]);
  expect(await asks()).toBe(false);
});
