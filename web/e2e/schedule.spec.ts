import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import type { ConvexHttpClient } from "convex/browser";
import { api, shot, type TestUser, test } from "./fixtures";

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

async function seedJob(convex: ConvexHttpClient, userId: string) {
  const base = { expected_user_id: userId, payroll_revision: PAYROLL };
  const job = randomUUID();
  await convex.mutation(api.jobs.insert, { ...base, row: { id: job, name: "Harbor Cafe", color: "#3B82F6", is_default: true, sort_order: 0, currency: "kr" } });
  await convex.mutation(api.wageSnapshots.insert, {
    ...base,
    row: { id: randomUUID(), job_id: job, hourly_wage: WAGE, supplements: { rules: [] }, overtime: { enabled: false, weeklyThresholdHours: 40, rules: [] }, tax_enabled: false, break_enabled: false },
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
  if (await toggle.isVisible()) await toggle.click();
  await expect(page.getByTestId("schedule-list")).toBeVisible();
}
async function showCalendar(page: Page) {
  await expect(page.getByRole("heading", { level: 1, name: "Schedule" })).toBeVisible();
  const toggle = page.getByRole("button", { name: "Show calendar" });
  if (await toggle.isVisible()) await toggle.click();
  await expect(page.getByTestId("calendar")).toBeVisible();
}
/** The total of the week holding the seeded shifts, not the empty week the today placeholder opens. */
const weekTotal = (page: Page) => page.locator("[data-week]", { has: page.getByTestId("shift-row") }).getByTestId("week-total");
const settled = (locator: ReturnType<Page["locator"]>) => locator.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));

test("shifts on three dates show in the calendar and the list with the engine's pay", async ({ page, accounts }) => {
  const user = await accounts.create();
  const [d1, d2, d3] = [monday, addDays(monday, 1), addDays(monday, 2)];
  await seedShifts(accounts, user, [[d1, "09:00", "17:00"], [d2, "08:00", "12:00"], [d3, "10:00", "18:00"]]);
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showCalendar(page);

  await expect(cell(page, d1)).toHaveAttribute("aria-label", /1 shift, 09:00 AM to 05:00 PM, 1,600 kr/);
  await expect(cell(page, d2)).toHaveAttribute("aria-label", /1 shift, 08:00 AM to 12:00 PM, 800 kr/);
  await expect(cell(page, d3)).toHaveAttribute("aria-label", /1 shift, 10:00 AM to 06:00 PM, 1,600 kr/);
  await expect(cell(page, addDays(d3, 1))).not.toHaveAttribute("aria-label", /shift/);
  await shot(page, "schedule", "calendar-hours");

  await page.getByRole("radio", { name: "Earnings" }).click();
  await expect(cell(page, d1)).toContainText("1,600");
  await expect(cell(page, d2)).toContainText("800");
  await shot(page, "schedule", "calendar-money");

  await cell(page, d1).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByTestId("shift-row")).toHaveCount(1);
  await settled(sheet);
  await expect(sheet.getByTestId("shift-pay")).toHaveText("1,600 kr");
  await shot(page, "schedule", "day-sheet");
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
  for (const date of expected) await expect(cell(page, date)).toHaveAttribute("aria-label", /1 shift, 06:00 AM to 10:00 AM, 800 kr/);
  for (const date of [addDays(monday, 7), addDays(monday, 21)]) await expect(cell(page, date)).not.toHaveAttribute("aria-label", /shift/);

  await showList(page);
  await expect(page.getByTestId("schedule-list").getByTestId("shift-row")).toHaveCount(expected.length);
  await expect(page.getByTestId("schedule-list").getByTestId("shift-row").first().getByRole("button").first()).toHaveAttribute("aria-label", /Recurring Shift/);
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
  await page.getByTestId("selection-bar").getByRole("button", { name: "Confirm" }).click();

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
  const bar = page.getByTestId("selection-bar");
  await expect(bar).toContainText("2 selected");
  await bar.getByRole("button", { name: "Delete" }).click();
  await expect(bar).toContainText("Delete 2 shifts?");
  await expect(bar).toContainText("only removed on the selected dates");
  await bar.getByRole("button", { name: "Delete" }).click();

  await expect.poll(() => liveShifts(accounts, user)).toEqual([]);
  const state = await accounts.seed(user, async (convex) => {
    const pulled = (await convex.query(api.sync.pull, { table: "user_shifts", after: 0, payroll_revision: PAYROLL })) as { rows: Row[] };
    const patterns = (await convex.query(api.recurringShifts.list, { payroll_revision: PAYROLL })) as Row[];
    return { deleted: pulled.rows.filter((r) => r.shift_date === stored).map((r) => r.deleted_at), exclusions: patterns.find((p) => p.id === patternId)?.exclusions };
  });
  expect(state.deleted.length).toBe(1);
  expect(state.deleted[0]).toBeTruthy();
  expect(state.exclusions).toEqual([monday]);
  await expect(cell(page, monday)).not.toHaveAttribute("aria-label", /shift/);
  await expect(cell(page, addDays(monday, 14))).toHaveAttribute("aria-label", /1 shift/);
});

test("an overlapping pair is marked and only one counts in the week total", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedShifts(accounts, user, [[monday, "09:00", "17:00"], [monday, "12:00", "16:00"]]);
  await accounts.signIn(page, user);
  await page.goto("/schedule");
  await showList(page);

  const rows = page.getByTestId("schedule-list").getByTestId("shift-row");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toHaveAttribute("data-conflict", "true");
  await expect(rows.nth(1)).toHaveAttribute("data-conflict", "true");
  await expect(rows.nth(0).getByRole("button").first()).toHaveAttribute("aria-label", /Conflict/);
  // The lower-paid shift (4 h) counts, the 8 h one is left out.
  await expect(page.getByTestId("shift-pay").nth(0)).toHaveText("1,600 kr");
  await expect(rows.nth(0)).toContainText("Not included in total");
  await expect(rows.nth(1)).not.toContainText("Not included in total");
  await expect(weekTotal(page)).toHaveText("800 kr");
  await shot(page, "schedule", "conflict");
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
