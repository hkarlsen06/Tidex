import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import type { ConvexHttpClient } from "convex/browser";
import { api, shot, type TestUser, test } from "./fixtures";

const PAYROLL = "2026-11";
const WORK_CALENDAR = fileURLToPath(new URL("./data/work-calendar.ics", import.meta.url));

// The fixture's UTC and TZID times are read in Oslo.
test.use({ timezoneId: "Europe/Oslo" });

const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });

type Shift = { job_id: string; shift_date: string; start_time: string; end_time: string; deleted_at?: string | null };

/** A job with pay set up and one shift that the calendar file also lists. */
async function seedJob(accounts: { seed: <T>(user: TestUser, run: (convex: ConvexHttpClient, id: string) => Promise<T>) => Promise<T> }, user: TestUser, withShift = true) {
  return await accounts.seed(user, async (convex, userId) => {
    const job = randomUUID();
    await convex.mutation(api.jobs.insert, { row: { id: job, name: "Harbor Cafe", is_default: true }, expected_user_id: userId, payroll_revision: PAYROLL });
    await convex.mutation(api.wageSnapshots.insert, {
      row: { id: randomUUID(), job_id: job, hourly_wage: 200, supplements: { rules: [] }, overtime: {} },
      expected_user_id: userId,
      payroll_revision: PAYROLL,
    });
    if (withShift) await convex.mutation(api.userShifts.insert, {
      row: { id: randomUUID(), job_id: job, shift_date: "2026-01-17", start_time: "10:00", end_time: "18:00" },
      expected_user_id: userId,
      payroll_revision: PAYROLL,
    });
    return job;
  });
}

const shiftsOf = (accounts: Parameters<typeof seedJob>[0], user: TestUser) =>
  accounts.seed(user, async (convex) => {
    const rows = (await convex.query(api.userShifts.list, { payroll_revision: PAYROLL })) as Shift[];
    return rows.map((s) => `${s.shift_date} ${s.start_time}-${s.end_time}`);
  });

const subscriptionOf = (accounts: Parameters<typeof seedJob>[0], user: TestUser) =>
  accounts.seed(user, async (convex) => (await convex.query(api.calendarSubscriptions.get, {})) as { is_active: boolean; content_mode: string | null; token_suffix: string | null });

test("calendar sync: create a feed, change what it includes, rotate it, turn it off", async ({ page, accounts, request }) => {
  const user = await accounts.create();
  await accounts.signIn(page, user);
  await page.goto("/settings/calendar-sync");
  await expect(heading(page, "Calendar sync")).toBeVisible();
  await expect(page.getByRole("radio", { name: "Both" })).toBeChecked();
  await shot(page, "calendar", "sync-off");

  await page.getByRole("radio", { name: "Shifts", exact: true }).click();
  await page.getByRole("button", { name: "Show in Calendar app" }).click();

  const feedUrl = page.getByTestId("calendar-feed-url");
  await expect(feedUrl).toContainText("/calendar-feed/tidex_cal_");
  const first = (await feedUrl.textContent())!;
  expect((await request.get(first)).status()).toBe(200);
  await expect(page.getByRole("link", { name: "Add to Apple Calendar" })).toHaveAttribute("href", first.replace(/^https?/, "webcal"));
  await expect(page.getByRole("link", { name: "Add to Google Calendar" })).toHaveAttribute("href", /^https:\/\/calendar\.google\.com\/calendar\/r\?cid=webcal/);
  await expect(page.getByRole("link", { name: "Add to Outlook", exact: true })).toHaveAttribute("href", /outlook\.live\.com.*addfromweb.*url=https?%3A/);
  await shot(page, "calendar", "sync-new-link");

  // The mode that was picked before setup is what the feed has.
  await expect.poll(async () => (await subscriptionOf(accounts, user)).content_mode).toBe("shifts_only");
  await page.getByRole("radio", { name: "Events" }).click();
  await expect.poll(async () => (await subscriptionOf(accounts, user)).content_mode).toBe("events_only");
  await expect(page.getByRole("radio", { name: "Events" })).toBeChecked();

  await page.getByRole("button", { name: "Create new calendar link" }).click();
  const warning = page.getByRole("alertdialog");
  await expect(warning).toContainText("including your iPhone");
  await shot(page, "calendar", "sync-rotate-warning");
  await warning.getByRole("button", { name: "Create new calendar link" }).click();

  await expect(feedUrl).not.toHaveText(first);
  const second = (await feedUrl.textContent())!;
  expect(second).toContain("/calendar-feed/tidex_cal_");
  expect((await request.get(second)).status()).toBe(200);
  expect((await request.get(first)).status()).toBe(404);
  // Rotating keeps what the feed includes.
  await expect(page.getByRole("radio", { name: "Events" })).toBeChecked();

  // Back on the screen later, the link is not retrievable: only its end and when a calendar app last read it.
  await page.reload();
  await expect(feedUrl).toHaveCount(0);
  await expect(page.getByText(`Link ending in ${second.slice(-12, -4)}`)).toBeVisible();
  await expect(page.getByText(/^Last used /)).toBeVisible();
  await shot(page, "calendar", "sync-on");

  await page.getByRole("button", { name: "Stop syncing" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Stop syncing" }).click();
  await expect(page.getByRole("button", { name: "Show in Calendar app" })).toBeVisible();
  expect((await subscriptionOf(accounts, user)).is_active).toBe(false);
  expect((await request.get(second)).status()).toBe(404);
});

test("calendar import: a file's timed shifts land in the chosen job, without duplicates", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedJob(accounts, user);
  await accounts.signIn(page, user);
  await page.goto("/settings/calendar-import");
  await expect(heading(page, "Import from calendar")).toBeVisible();
  await expect(page.getByRole("button", { name: "Choose .ics file" })).toBeVisible();
  await shot(page, "calendar", "import-start");

  await page.locator("input[type=file]").setInputFiles(WORK_CALENDAR);

  // The all-day, cancelled and already-saved events are left out.
  const rows = page.getByTestId("import-shift");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("Morning shift");
  await expect(rows.nth(0)).toContainText("09:00");
  await expect(rows.nth(1)).toContainText("Night shift, bar");
  await expect(rows.nth(1)).toContainText("18:00");
  await expect(rows.nth(1)).toContainText("06:00");
  await expect(page.getByText("Already in Tidex and skipped: 1")).toBeVisible();
  await shot(page, "calendar", "import-preview");

  await page.getByRole("button", { name: "Import shifts (2)" }).click();
  await expect(page.getByRole("heading", { name: "Shifts imported" })).toBeVisible();
  await expect(page.getByText("Shifts added: 2")).toBeVisible();
  await expect(page.getByRole("link", { name: "View schedule" })).toBeVisible();
  await shot(page, "calendar", "import-done");

  expect(await shiftsOf(accounts, user)).toEqual(["2026-01-12 09:00-17:00", "2026-01-13 18:00-06:00", "2026-01-17 10:00-18:00"]);

  // The same file again has nothing new.
  await page.locator("input[type=file]").setInputFiles(WORK_CALENDAR);
  await expect(page.getByText("All shifts in this calendar are already in Tidex.")).toBeVisible();
  await expect(page.getByText("Already in Tidex and skipped: 3")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Import shifts/ })).toHaveCount(0);
  expect(await shiftsOf(accounts, user)).toHaveLength(3);
});

test("calendar import: a file without shifts and a job without pay setup say so", async ({ page, accounts }) => {
  const user = await accounts.create();
  await accounts.signIn(page, user);
  await page.goto("/settings/calendar-import");
  await expect(page.getByText("Finish pay setup for this job before adding shifts.")).toBeVisible();

  await accounts.seed(user, async (convex, userId) => {
    const job = randomUUID();
    await convex.mutation(api.jobs.insert, { row: { id: job, name: "Harbor Cafe", is_default: true }, expected_user_id: userId, payroll_revision: PAYROLL });
    await convex.mutation(api.wageSnapshots.insert, {
      row: { id: randomUUID(), job_id: job, hourly_wage: 200, supplements: { rules: [] }, overtime: {} },
      expected_user_id: userId,
      payroll_revision: PAYROLL,
    });
  });
  await page.reload();
  await page.locator("input[type=file]").setInputFiles({
    name: "all-day.ics",
    mimeType: "text/calendar",
    buffer: Buffer.from("BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20260115\r\nDTEND;VALUE=DATE:20260116\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"),
  });
  await expect(page.getByText("No shifts with a start and end time were found in this calendar.")).toBeVisible();
});

test("calendar import: a user's first shifts play the first-shift confetti", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedJob(accounts, user, false);
  await accounts.signIn(page, user);
  await page.goto("/settings/calendar-import");
  await page.locator("input[type=file]").setInputFiles(WORK_CALENDAR);
  await expect(page.getByTestId("import-shift").first()).toBeVisible();
  await page.getByRole("button", { name: /^Import shifts/ }).click();
  await expect(page.getByRole("heading", { name: "Shifts imported" })).toBeVisible();

  // Some pixel of the confetti canvas is painted while it plays.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const canvas = document.querySelector<HTMLCanvasElement>("canvas[aria-hidden]");
        const data = canvas?.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height).data;
        return data ? data.some((value, i) => i % 4 === 3 && value > 0) : false;
      }),
    )
    .toBe(true);
});
