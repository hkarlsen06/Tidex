import { randomUUID } from "node:crypto";
import { expect, type Locator, type Page } from "@playwright/test";
import type { ConvexHttpClient } from "convex/browser";
import { api, shot, type TestUser, test } from "./fixtures";

const PAYROLL = "2026-11";

test.use({ timezoneId: "Europe/Oslo" });

type Accounts = { seed: <T>(user: TestUser, run: (convex: ConvexHttpClient, id: string) => Promise<T>) => Promise<T> };
type ShiftRow = {
  id: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  note?: string;
  custom_pause_windows?: unknown;
  custom_supplements?: unknown;
};
type PatternRow = { id: string; exclusions?: string[]; end_condition?: unknown; date_specific_notes?: Record<string, string> };
type EventRow = { id: string; note: string; start_time?: string; end_time?: string };

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(new Date());
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
/** The first Monday of this month (day 1-7), so +14 stays inside the month. */
const monday = (() => {
  let date = `${today.slice(0, 7)}-01`;
  while (new Date(`${date}T00:00:00Z`).getUTCDay() !== 1) date = addDays(date, 1);
  return date;
})();

async function seed(accounts: Accounts, user: TestUser, run: (ctx: { convex: ConvexHttpClient; base: object; job: string }) => Promise<void>) {
  await accounts.seed(user, async (convex, userId) => {
    const base = { expected_user_id: userId, payroll_revision: PAYROLL };
    const job = randomUUID();
    await convex.mutation(api.jobs.insert, { ...base, row: { id: job, name: "Harbor Cafe", is_default: true, sort_order: 0, currency: "kr" } });
    await convex.mutation(api.wageSnapshots.insert, {
      ...base,
      row: { id: randomUUID(), job_id: job, hourly_wage: 200, supplements: { rules: [] }, overtime: { enabled: false, weeklyThresholdHours: 40, rules: [] }, tax_enabled: false },
    });
    await run({ convex, base, job });
  });
}

const rows = <T>(accounts: Accounts, user: TestUser, query: "userShifts" | "recurringShifts" | "events") =>
  accounts.seed(user, async (convex) => (await convex.query(api[query].list, { payroll_revision: PAYROLL })) as T[]);

const settled = (locator: Locator) => locator.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));

async function showList(page: Page) {
  await expect(page.getByTestId("calendar").or(page.getByTestId("schedule-list")).first()).toBeVisible();
  const toggle = page.getByRole("button", { name: "Show list" });
  if (await toggle.isVisible()) await toggle.click();
  await expect(page.getByTestId("schedule-list")).toBeVisible();
}

/** Opens a shift's details from its list row, matched by the row's accessible name. */
async function openShift(page: Page, name: RegExp) {
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByTestId("shift-row").getByRole("button", { name }).first().click();
  const dialog = page.getByRole("dialog", { name: "Shift Details" });
  await expect(dialog).toBeVisible();
  await settled(dialog);
  return dialog;
}

/** Types a time into a segmented time field (en-US: hour, minute, AM/PM). */
async function setTime(field: Locator, time: string) {
  const [hours, minutes] = time.split(":").map(Number) as [number, number];
  await field.locator('[data-type="hour"]').click();
  await field.page().keyboard.type(String(hours % 12 === 0 ? 12 : hours % 12).padStart(2, "0"));
  await field.locator('[data-type="minute"]').click();
  await field.page().keyboard.type(String(minutes).padStart(2, "0"));
  await field.locator('[data-type="dayPeriod"]').click();
  await field.page().keyboard.type(hours < 12 ? "A" : "P");
}

const longDay = (date: string) => new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

test("edit a shift's time and note, then its pause windows and supplements", async ({ page, accounts }) => {
  const user = await accounts.create();
  const date = addDays(monday, 1);
  await seed(accounts, user, async ({ convex, base, job }) => {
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
  await setTime(dialog.locator("label, div").filter({ has: page.locator('[data-type="hour"]') }).filter({ hasText: "End" }).last(), "20:00");
  await dialog.getByPlaceholder("Add a private note").fill("Inventory night");
  await shot(page, "schedule", "shift-edit");
  await save.click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await rows<ShiftRow>(accounts, user, "userShifts")).map((s) => `${s.shift_date} ${s.start_time}-${s.end_time} ${s.note}`)).toEqual([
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
  await expect.poll(async () => (await rows<ShiftRow>(accounts, user, "userShifts"))[0]?.custom_pause_windows).toEqual({ windows: [{ start: "10:00", end: "10:30" }] });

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
    .poll(async () => (await rows<ShiftRow>(accounts, user, "userShifts"))[0]?.custom_supplements)
    .toMatchObject({ rules: [{ from: "21:00", to: "06:00", rate: 50, isCustom: true }] });

  dialog = await openShift(page, new RegExp(longDay(date)));
  await dialog.getByRole("button", { name: "Supplements" }).click();
  await settled(supplements);
  await supplements.getByRole("button", { name: "Reset to standard" }).click();
  await supplements.getByRole("button", { name: "Save" }).click();
  await expect.poll(async () => (await rows<ShiftRow>(accounts, user, "userShifts"))[0]?.custom_supplements ?? null).toBeNull();
});

test("a recurring occurrence: edit converts it, exclude one date, stop after a date", async ({ page, accounts }) => {
  const user = await accounts.create();
  const pattern = randomUUID();
  await seed(accounts, user, async ({ convex, base, job }) => {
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
  await setTime(dialog.locator("label, div").filter({ has: page.locator('[data-type="hour"]') }).filter({ hasText: "Start" }).last(), "09:00");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await rows<ShiftRow>(accounts, user, "userShifts")).map((s) => `${s.shift_date} ${s.start_time}-${s.end_time}`)).toEqual([`${second} 09:00-16:00`]);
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
});

test("edit an event's note from its details", async ({ page, accounts }) => {
  const user = await accounts.create();
  const date = addDays(today, 1) <= `${today.slice(0, 7)}-31` && addDays(today, 1).slice(0, 7) === today.slice(0, 7) ? addDays(today, 1) : today;
  await seed(accounts, user, async ({ convex, base }) => {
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
  await shot(page, "schedule", "event-details");
  await dialog.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByRole("textbox").first().fill("Dentist, bring forms");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await rows<EventRow>(accounts, user, "events")).map((e) => e.note)).toEqual(["Dentist, bring forms"]);
});
