import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, type Locator, type Page } from "@playwright/test";
import type { ConvexHttpClient } from "convex/browser";
import { api, shot, type TestUser, test } from "./fixtures";

const PAYROLL = "2026-11";
const ZONE = "Europe/Oslo";
test.use({ timezoneId: ZONE });

const pad = (n: number) => String(n).padStart(2, "0");

/** The month the browser's clock is in, in the test zone. */
function thisMonth() {
  const [year, month, day] = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(new Date()).split("-").map(Number) as [number, number, number];
  const previous = month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
  const earlier = previous.month === 1 ? { year: previous.year - 1, month: 12 } : { year: previous.year, month: previous.month - 1 };
  return { year, month, day, previous, earlier, last: new Date(Date.UTC(year, month, 0)).getUTCDate() };
}
const date = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`;
const monthName = (year: number, month: number) => new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1)));

type Convex = ConvexHttpClient;
type Seeder = <T>(user: TestUser, run: (convex: Convex, userId: string) => Promise<T>) => Promise<T>;

async function seedJob(convex: Convex, userId: string, job: { name: string; wage: number; currency?: string; isDefault?: boolean }) {
  const id = randomUUID();
  const base = { expected_user_id: userId, payroll_revision: PAYROLL };
  await convex.mutation(api.jobs.insert, {
    ...base,
    row: { id, name: job.name, color: "#3B82F6", is_default: job.isDefault ?? false, sort_order: job.isDefault ? 0 : 1, currency: job.currency ?? "kr" },
  });
  await convex.mutation(api.wageSnapshots.insert, {
    ...base,
    row: { id: randomUUID(), job_id: id, hourly_wage: job.wage, supplements: { rules: [] }, overtime: { enabled: false, weeklyThresholdHours: 40, rules: [] }, tax_enabled: false },
  });
  return id;
}

async function seedShift(convex: Convex, userId: string, jobId: string, day: string, start: string, end: string) {
  await convex.mutation(api.userShifts.insert, {
    expected_user_id: userId,
    payroll_revision: PAYROLL,
    row: { id: randomUUID(), job_id: jobId, shift_date: day, start_time: start, end_time: end },
  });
}

/**
 * Harbor Café pays 200 an hour and Night Library 300. The previous month has two 8-hour Harbor
 * shifts (7.5 paid hours, 1 500 each). This month has a Harbor hour (200) and a Library hour (300)
 * on the 1st, both over by 03:00, and a Harbor hour (200) on the last day that is still planned.
 */
async function seedTwoMonths(accounts: { seed: Seeder }, user: TestUser) {
  const now = thisMonth();
  await accounts.seed(user, async (convex, userId) => {
    const harbor = await seedJob(convex, userId, { name: "Harbor Café", wage: 200, isDefault: true });
    const library = await seedJob(convex, userId, { name: "Night Library", wage: 300 });
    for (const day of [3, 10]) await seedShift(convex, userId, harbor, date(now.previous.year, now.previous.month, day), "08:00", "16:00");
    await seedShift(convex, userId, harbor, date(now.year, now.month, 1), "00:00", "01:00");
    await seedShift(convex, userId, library, date(now.year, now.month, 1), "02:00", "03:00");
    await seedShift(convex, userId, harbor, date(now.year, now.month, now.last), "22:00", "23:00");
  });
  return now;
}

/** Reads the downloaded PDF on a browser without a system share sheet. */
async function exportPdf(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(navigator, "canShare", { value: undefined, configurable: true });
  });
  const pending = page.waitForEvent("download");
  await page.getByTestId("stats-export").click();
  const download = await pending;
  const bytes = readFileSync(await download.path());
  expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  return { name: download.suggestedFilename(), bytes };
}

const hero = (page: Page) => page.getByTestId("stats-hero-summary");
const metrics = (page: Page) => page.getByTestId("stats-metrics");
const period = (page: Page, name: "Month" | "Year") => page.getByRole("radio", { name });
const gain = /[-−]/;

/** Waits until an option has stopped moving. The list slides in on a phone, and a click before it settles can close it. */
async function settled(option: Locator) {
  await expect(option).toBeVisible();
  let previous = "";
  await expect
    .poll(
      async () => {
        const box = JSON.stringify(await option.boundingBox());
        const still = box === previous;
        previous = box;
        return still;
      },
      { intervals: [200], timeout: 10_000 },
    )
    .toBe(true);
}

/** Picks a job in the filter once the list has settled, and waits for it to close. */
async function chooseJob(page: Page, name: string) {
  await page.getByRole("combobox", { name: "Job" }).click();
  const option = page.getByRole("option", { name });
  await settled(option);
  await option.click();
  await expect(page.getByRole("listbox")).toBeHidden();
}

async function openStats(page: Page, accounts: { signIn: (page: Page, user: TestUser) => Promise<void> }, user: TestUser) {
  await accounts.signIn(page, user);
  await page.goto("/stats");
  await expect(page.getByRole("heading", { level: 1, name: "Stats" })).toBeVisible();
}

test("the month page shows the engine's totals, the change on last month and what is earned so far", async ({ page, accounts }) => {
  const user = await accounts.create();
  const now = await seedTwoMonths(accounts, user);
  await openStats(page, accounts, user);

  await expect(hero(page)).toHaveText(`${monthName(now.year, now.month)}, before tax, 700 kr, 500 kr so far`);
  await expect(metrics(page)).toContainText("Hours3");
  await expect(metrics(page)).toContainText("Shifts3");
  await expect(metrics(page)).toContainText("Per hour233 kr");
  // 700 against 3 000 the month before.
  await expect(page.getByTestId("stats-change")).toContainText(new RegExp(`${gain.source}77% vs ${monthName(now.previous.year, now.previous.month)}`));
  await expect(page.getByTestId("stats-pace")).toContainText(`${monthName(now.year, now.month)} against ${monthName(now.previous.year, now.previous.month)}`);
  const monthPdf = await exportPdf(page);
  expect(monthPdf.name).toContain(`-${now.year}.pdf`);
  await shot(page, "stats", "month");

  // The month's pace chart reads out a day for the keyboard.
  const pace = page.getByRole("slider", { name: "Pace" });
  await pace.focus();
  await pace.press("Home");
  await expect(pace).toHaveAttribute("aria-valuenow", "1");
  await expect(pace).toHaveAttribute("aria-valuetext", new RegExp(`${monthName(now.year, now.month)} 500 kr`));
  await expect(page.getByTestId("stats-weeks")).toBeVisible();
});

test("the page opens with nothing sliding into place", async ({ page, accounts }) => {
  await page.addInitScript(() => {
    const moved: string[] = [];
    (window as unknown as { moved: string[] }).moved = moved;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as { sources: { node: Node | null; previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly }[] }[]) {
        for (const { node, previousRect: a, currentRect: b } of entry.sources) {
          moved.push(`${(node as Element | null)?.className ?? node?.nodeName}: ${Math.round(a.x)},${Math.round(a.y)} to ${Math.round(b.x)},${Math.round(b.y)}`);
        }
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  const user = await accounts.create();
  await seedTwoMonths(accounts, user);
  await openStats(page, accounts, user);
  await expect(page.getByTestId("stats-year")).toBeVisible();
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => (window as unknown as { moved: string[] }).moved)).toEqual([]);
});

test("the year page lists the months, and a month row opens that month", async ({ page, accounts }) => {
  const user = await accounts.create();
  const now = await seedTwoMonths(accounts, user);
  await openStats(page, accounts, user);

  await period(page, "Year").click();
  await expect(period(page, "Year")).toBeChecked();
  await expect(page.getByTestId("stats-months")).toBeVisible();
  await expect(page.getByTestId("stats-year-picker")).toContainText(String(now.year));
  const sameYear = now.previous.year === now.year;
  await expect(hero(page)).toContainText(`${now.year}, before tax, ${sameYear ? "3,700" : "700"} kr`);

  const row = (month: number) => page.getByTestId("stats-months").getByRole("button", { name: new RegExp(`^${monthName(now.year, month)},`) });
  await expect(row(now.month)).toContainText("700 kr");
  await expect(row(now.month)).toHaveAccessibleName(/700 kr, 3 h, 3 shifts/);
  if (sameYear) {
    await expect(row(now.previous.month)).toContainText("3,000 kr");
    await expect(page.getByTestId("stats-months")).toContainText(`Best month was ${monthName(now.year, now.previous.month)}, 3,000 kr`);
  }
  await expect(page.getByTestId("stats-employment")).toBeVisible();
  expect((await exportPdf(page)).name).toContain(`${now.year}`);
  await shot(page, "stats", "year");

  await row(now.month).click();
  await expect(period(page, "Month")).toBeChecked();
  await expect(hero(page)).toContainText(`${monthName(now.year, now.month)}, before tax, 700 kr`);

  // The year picker steps a year and keeps the month.
  await period(page, "Year").click();
  await page.getByRole("button", { name: "Previous year" }).click();
  await expect(page.getByTestId("stats-year-picker")).toContainText(String(now.year - 1));
  await expect(hero(page)).toContainText(`${now.year - 1}, before tax, 0 kr`);
  await period(page, "Month").click();
  await expect(page.getByTestId("stats-pace")).toBeHidden();
  await expect(hero(page)).toContainText(`${monthName(now.year - 1, now.month)} ${now.year - 1}, before tax`);
});

test("the job filter changes the figures", async ({ page, accounts }) => {
  const user = await accounts.create();
  const now = await seedTwoMonths(accounts, user);
  await openStats(page, accounts, user);
  await expect(hero(page)).toContainText("700 kr");

  const filter = page.getByRole("combobox", { name: "Job" });
  await expect(filter).toContainText("All jobs");
  await filter.click();
  await settled(page.getByRole("option", { name: "Night Library" }));
  await shot(page, "stats", "job-filter-open");
  await page.getByRole("option", { name: "Harbor Café" }).click();
  await expect(page.getByRole("listbox")).toBeHidden();

  // Harbor Café alone: 200 + 200 this month, one of them still planned.
  await expect(hero(page)).toHaveText(`${monthName(now.year, now.month)}, before tax, 400 kr, 200 kr so far`);
  await expect(metrics(page)).toContainText("Shifts2");
  await expect(page.getByTestId("stats-change")).toContainText(new RegExp(`${gain.source}87%`));

  // Night Library alone had no pay last month, so there is nothing to compare with.
  await chooseJob(page, "Night Library");
  await expect(hero(page)).toHaveText(`${monthName(now.year, now.month)}, before tax, 300 kr, No tax deducted`);
  await expect(page.getByTestId("stats-change")).toBeHidden();

  await chooseJob(page, "All jobs");
  await expect(hero(page)).toContainText("700 kr");
  await expect(filter).toContainText("All jobs");
});

test("month navigation follows the shared month", async ({ page, accounts }) => {
  const user = await accounts.create();
  const now = await seedTwoMonths(accounts, user);
  await openStats(page, accounts, user);

  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(hero(page)).toContainText(`${monthName(now.previous.year, now.previous.month)}${now.previous.year === now.year ? "" : ` ${now.previous.year}`}, before tax, 3,000 kr`);
  // Nothing was earned the month before that, so the page keeps only the way to add a shift.
  await expect(page.getByTestId("stats-change")).toBeHidden();

  // The month is the same on the other tabs and when Stats comes back.
  await page.getByRole("link", { name: "Schedule" }).last().click();
  await expect(page.getByRole("heading", { level: 1, name: "Schedule" })).toBeVisible();
  await page.getByRole("link", { name: "Stats" }).last().click();
  await expect(hero(page)).toContainText("3,000 kr");
  await expect(page.getByRole("button", { name: "Next month" })).toBeVisible();

  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(hero(page)).toContainText("No shifts logged");
  await expect(page.getByTestId("stats-add-shift")).toBeVisible();
  await expect(page.getByTestId("stats-export")).toHaveCount(0);

  await page.getByRole("button", { name: "Next month" }).click();
  await page.getByRole("button", { name: "Next month" }).click();
  await expect(hero(page)).toContainText("700 kr");
});

test("an empty month keeps the page's height while scrolled down, then collapses at the top", async ({ page, accounts }, testInfo) => {
  test.skip(testInfo.project.name !== "phone", "only the phone page scrolls");
  const user = await accounts.create();
  await seedTwoMonths(accounts, user);
  await openStats(page, accounts, user);

  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(hero(page)).toContainText("3,000 kr");
  const height = () => page.evaluate(() => document.documentElement.scrollHeight);
  const full = await height();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);

  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(hero(page)).toContainText("No shifts logged");
  await expect(page.getByTestId("stats-add-shift")).toBeVisible();
  await expect(page.getByTestId("stats-export")).toBeHidden();
  expect(await height()).toBeGreaterThan(full - 20);

  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.getByTestId("stats-export")).toHaveCount(0);
  expect(await height()).toBeLessThan(full - 200);
});

test("pay in another currency is told apart and listed", async ({ page, accounts }) => {
  const user = await accounts.create();
  const now = thisMonth();
  await accounts.seed(user, async (convex, userId) => {
    const harbor = await seedJob(convex, userId, { name: "Harbor Café", wage: 200, isDefault: true });
    const library = await seedJob(convex, userId, { name: "Night Library", wage: 20, currency: "$" });
    await seedShift(convex, userId, harbor, date(now.year, now.month, 1), "00:00", "01:00");
    await seedShift(convex, userId, library, date(now.year, now.month, 1), "02:00", "03:00");
  });
  await openStats(page, accounts, user);

  await expect(hero(page)).toContainText("200 kr");
  const chip = page.getByTestId("stats-currency-chip");
  await expect(chip).toContainText("+ $20");
  await chip.click();
  // An anchored popover, the same one Home opens from its total.
  const breakdown = page.getByTestId("currency-breakdown");
  await expect(breakdown).toContainText("Night Library");
  await expect(breakdown).toContainText("$20");
  await shot(page, "stats", "currency-popover");
});

test("a new user is asked to add a job, then to add a first shift", async ({ page, accounts }) => {
  const user = await accounts.create();
  await openStats(page, accounts, user);
  await expect(page.getByRole("heading", { name: "Add a job to see your pay" })).toBeVisible();
  await page.getByRole("button", { name: "Add a job" }).click();
  await expect(page.getByRole("dialog", { name: "Add another job" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("Expected pay for each pay period")).toBeVisible();
  await expect(page.getByTestId("stats-period")).toBeHidden();
  await shot(page, "stats", "empty");

  await accounts.seed(user, async (convex, userId) => {
    await seedJob(convex, userId, { name: "Harbor Café", wage: 200, isDefault: true });
  });
  await expect(page.getByRole("heading", { name: "Add your first shift" })).toBeVisible();
  await expect(page.getByTestId("stats-first-shift")).toHaveAttribute("href", "/add");
  await shot(page, "stats", "empty-first-shift");
});
