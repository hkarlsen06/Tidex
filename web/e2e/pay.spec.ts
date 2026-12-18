import { randomUUID } from "node:crypto";
import { expect, type Locator, type Page } from "@playwright/test";
import type { ConvexHttpClient } from "convex/browser";
// The shared pay engine prices the rows the screens wrote, as the app does.
import {
  addDays,
  CALENDAR_MONTH_PERIOD,
  changingPayPeriod,
  computeShiftsInRange,
  firstUnpaidWindow,
  type PayrollInput,
  shiftGrossPay,
  type StoredPayPeriod,
  zonedISODate,
} from "../../backend/convex/lib/shared/payroll";
import { tariffCatalogue } from "../../backend/convex/lib/tariffCatalogue";
import { api, makeAdmin, shot, type TestUser, test } from "./fixtures";

const PAYROLL = "2026-11";
const ZONE = "Europe/Oslo";
test.use({ timezoneId: ZONE });

// A render error in a sheet unmounts it silently, so surface page errors in the output.
test.beforeEach(({ page }) => {
  page.on("pageerror", (error) => console.log(`PAGEERROR ${error.message}\n${error.stack ?? ""}`.slice(0, 1500)));
  page.on("console", (m) => m.type() === "error" && console.log(`CONSOLEERROR ${m.text().slice(0, 600)}`));
});

type Accounts = { seed: <T>(user: TestUser, run: (convex: ConvexHttpClient, id: string) => Promise<T>) => Promise<T> };
type Row = Record<string, unknown> & { id: string };

const today = () => zonedISODate(new Date(), ZONE);
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });

/**
 * Waits until a sheet has stopped moving. Phone sheets slide and resize with their content, and a
 * tap during that lands on the backdrop and closes them.
 */
async function settled(dialog: Locator): Promise<Locator> {
  await expect(dialog).toBeVisible();
  let previous = "";
  await expect
    .poll(
      async () => {
        const box = JSON.stringify(await dialog.boundingBox());
        const still = box === previous;
        previous = box;
        return still;
      },
      { intervals: [150], timeout: 10_000 },
    )
    .toBe(true);
  return dialog;
}

/** Taps a control inside a sheet once the sheet has stopped moving. */
async function tap(dialog: Locator, control: Locator) {
  await settled(dialog);
  await control.click();
}

const sheet = async (page: Page, title: string | RegExp) => settled(page.getByRole("dialog", { name: title }));

/** Types an ISO date into a segmented date field (month, day, year in en-US). */
async function typeDate(field: Locator, iso: string) {
  const [y, m, d] = iso.split("-");
  await field.getByRole("spinbutton").first().click();
  await field.page().keyboard.type(`${m}${d}${y}`);
}

/** Types an hourly rate into the wage slider's text entry. */
async function setWage(scope: Locator, amount: number) {
  await scope.getByTestId("wage.type-rate").click();
  const input = scope.getByRole("textbox", { name: "Hourly wage" });
  await input.fill(String(amount));
  await input.press("Enter");
}

async function rows(accounts: Accounts, user: TestUser) {
  return await accounts.seed(user, async (convex) => {
    const args = { payroll_revision: PAYROLL };
    const [jobs, snapshots, shifts, settings] = await Promise.all([
      convex.query(api.jobs.list, args) as Promise<Row[]>,
      convex.query(api.wageSnapshots.list, args) as Promise<Row[]>,
      convex.query(api.userShifts.list, args) as Promise<Row[]>,
      convex.query(api.userSettings.mine, {}) as Promise<Row | null>,
    ]);
    const live = <T extends Row>(list: T[]) => list.filter((r) => r.deleted_at == null);
    return { jobs: live(jobs), snapshots: live(snapshots), shifts: live(shifts), settings };
  });
}

/** Gross pay per shift date, priced by the engine from the rows on the server. */
async function grossByDate(accounts: Accounts, user: TestUser, from: string, to: string) {
  const data = await rows(accounts, user);
  const input = { settings: data.settings, jobs: data.jobs, snapshots: data.snapshots, shifts: data.shifts, recurring: [] } as unknown as PayrollInput;
  return Object.fromEntries(computeShiftsInRange(input, from, to, ZONE).map((s) => [s.shift.shift_date, shiftGrossPay(s)]));
}

async function insertShifts(accounts: Accounts, user: TestUser, jobId: string, dates: string[]) {
  await accounts.seed(user, async (convex, userId) => {
    for (const date of dates) {
      await convex.mutation(api.userShifts.insert, {
        row: { id: randomUUID(), job_id: jobId, shift_date: date, start_time: "10:00", end_time: "14:00" },
        expected_user_id: userId,
        payroll_revision: PAYROLL,
      });
    }
  });
}

/** A default job paid 200 an hour, with no break deduction and no tax. */
async function seedJob(accounts: Accounts, user: TestUser, name = "Harbor Cafe", extra: Record<string, unknown> = {}) {
  return await accounts.seed(user, async (convex, userId) => {
    const job = randomUUID();
    await convex.mutation(api.jobs.insert, {
      row: { id: job, name, is_default: extra.is_default ?? true, sort_order: extra.sort_order ?? 0, currency: "kr", payroll_day: extra.payroll_day ?? 15 },
      expected_user_id: userId,
      payroll_revision: PAYROLL,
    });
    await convex.mutation(api.wageSnapshots.insert, {
      row: {
        id: randomUUID(),
        job_id: job,
        hourly_wage: 200,
        supplements: { rules: [] },
        overtime: {},
        break_enabled: false,
        break_method: "none",
        tax_enabled: false,
        tax_percentage: 0,
        ...extra.snapshot as object,
      },
      expected_user_id: userId,
      payroll_revision: PAYROLL,
    });
    return job;
  });
}

/** A job's row in the jobs list. Its accessible name also carries the Default and Setup required badges. */
const jobRow = (page: Page, name: string) => page.getByRole("button", { name: new RegExp(`^${name}\\b`) });

async function openJob(page: Page, name: string) {
  await page.goto("/settings/jobs");
  await expect(heading(page, "Manage jobs")).toBeVisible();
  await jobRow(page, name).click();
  await expect(page.getByText("Something here has changed")).toBeVisible();
}

/** Opens "Something here has changed", ticks the items and continues to the editor. */
async function startChange(page: Page, items: string[]) {
  await page.getByRole("button", { name: "Something here has changed" }).click();
  const checklist = await sheet(page, "What changed?");
  for (const item of items) await tap(checklist, checklist.getByText(item, { exact: true }));
  await tap(checklist, checklist.getByRole("button", { name: "Continue" }));
  return await sheet(page, /.+/);
}

test("create a job with an hourly wage and see a shift priced", async ({ page, accounts }) => {
  const user = await accounts.create();
  await accounts.signIn(page, user);

  await page.goto("/settings/jobs");
  await expect(heading(page, "Manage jobs")).toBeVisible();
  await shot(page, "pay", "jobs-empty");
  await page.getByRole("button", { name: "Add another job" }).click();

  let dialog = await sheet(page, "Add another job");
  await dialog.getByLabel("Job name").fill("Corner Bakery");
  await shot(page, "pay", "add-job");
  await tap(dialog, dialog.getByRole("button", { name: "Continue" }));

  dialog = await sheet(page, "Choose your wage type");
  await setWage(dialog, 250);
  await tap(dialog, dialog.getByRole("button", { name: "Continue" }));
  dialog = await sheet(page, "Supplements");
  await tap(dialog, dialog.getByRole("button", { name: "Continue" }));
  dialog = await sheet(page, "Almost done");
  await tap(dialog, dialog.getByRole("button", { name: "Save" }));
  await expect(dialog).toBeHidden();

  await expect(page.getByText("Corner Bakery").first()).toBeVisible();
  const data = await rows(accounts, user);
  const job = data.jobs.find((j) => j.name === "Corner Bakery")!;
  expect(job.is_default).toBe(true);
  const baseline = data.snapshots.find((s) => s.job_id === job.id)!;
  expect(baseline.hourly_wage).toBe(250);
  expect(baseline.from_date ?? null).toBeNull();

  const date = addDays(today(), -3);
  await insertShifts(accounts, user, job.id, [date]);
  // Four hours is under the 5.5 hour break threshold, so nothing is deducted.
  expect(await grossByDate(accounts, user, date, date)).toEqual({ [date]: 1000 });
  await shot(page, "pay", "job-pay-settings");
});

const snapshotsOf = async (accounts: Accounts, user: TestUser, jobId: string) =>
  (await rows(accounts, user)).snapshots.filter((s) => s.job_id === jobId).sort((a, b) => String(a.from_date ?? "").localeCompare(String(b.from_date ?? "")));
const jobOf = async (accounts: Accounts, user: TestUser, jobId: string) => (await rows(accounts, user)).jobs.find((j) => j.id === jobId);

test("a wage change from a future date leaves earlier shifts on the old rate", async ({ page, accounts }) => {
  const user = await accounts.create();
  const jobId = await seedJob(accounts, user);
  const before = addDays(today(), -2);
  const changeDate = addDays(today(), 14);
  const after = addDays(today(), 20);
  await insertShifts(accounts, user, jobId, [before, after]);
  await accounts.signIn(page, user);

  await openJob(page, "Harbor Cafe");
  await shot(page, "pay", "job-pay-settings");
  const editor = await startChange(page, ["Hourly wage"]);
  await typeDate(editor, changeDate);
  await setWage(editor, 300);
  await shot(page, "pay", "wage-editor");
  await tap(editor, editor.getByRole("button", { name: "Save" }));
  await expect(editor).toBeHidden();

  const snapshots = await snapshotsOf(accounts, user, jobId);
  expect(snapshots.map((s) => [s.from_date ?? null, s.hourly_wage])).toEqual([
    [null, 200],
    [changeDate, 300],
  ]);
  expect(await grossByDate(accounts, user, before, after)).toEqual({ [before]: 800, [after]: 1200 });
  await expect(page.locator('[data-testid^="pay-history.period."]')).toHaveCount(2);
});

test("pick a tariff agreement and a level", async ({ page, accounts }) => {
  const user = await accounts.create();
  const jobId = await seedJob(accounts, user, "Harbor Cafe", { snapshot: { wage_level: 0 } });
  await accounts.signIn(page, user);

  await openJob(page, "Harbor Cafe");
  const editor = await startChange(page, ["Pay grade"]);
  await tap(editor, editor.getByTestId("tariff.agreement"));
  const agreements = await sheet(page, "Choose agreement");
  await shot(page, "pay", "tariff-agreements");
  await tap(agreements, agreements.locator('[data-testid^="tariff.family."]').first());
  await expect(agreements).toBeHidden();
  // Some agreements split their rates by employment and similar choices; take the first of each.
  const dimensions = editor.locator('[data-testid^="tariff.dimension."]').getByRole("combobox");
  for (let i = 0; i < (await dimensions.count()); i++) {
    await expect(dimensions.nth(i)).toBeEnabled();
    await dimensions.nth(i).click();
    const options = await settled(page.getByRole("listbox"));
    await options.getByRole("option").first().click();
    await expect(page.getByRole("listbox")).toBeHidden();
  }
  await tap(editor, editor.getByTestId("tariff.category-picker"));
  const categories = await sheet(page, "Pay category");
  const category = categories.locator('[data-testid^="tariff.category."]').nth(1);
  const level = Number((await category.getAttribute("data-testid"))!.split(".").at(-1));
  await tap(categories, category);
  await expect(categories).toBeHidden();
  await expect(editor.getByTestId("pay-settings.hourly-wage")).toBeVisible();
  await shot(page, "pay", "tariff-selector");
  await tap(editor, editor.getByRole("button", { name: "Save" }));
  await expect(editor).toBeHidden();

  const saved = (await snapshotsOf(accounts, user, jobId)).at(-1)!;
  expect(saved.tariff_type_id).toBeTruthy();
  expect(saved.wage_level).toBe(level);
});

test("holiday supplements show separate dates for Christmas Eve and Christmas Day in pay and admin", async ({ page, accounts }) => {
  const user = await accounts.create();
  const userId = await makeAdmin(accounts, user);
  const { version } = tariffCatalogue.find((entry) => entry.type.id === "riksavtalen_other_355")!;
  const years = new Set(version.supplements.rules.flatMap((rule) => rule.shiftStartDates ?? []).map((date) => date.slice(0, 4)));
  const job = await seedJob(accounts, user, "Harbor Cafe", {
    snapshot: { tariff_type_id: version.tariff_type_id, wage_level: 1, hourly_wage: version.rates["1"], supplements: version.supplements, overtime: version.overtime },
  });
  await accounts.signIn(page, user);
  await page.goto(`/settings/jobs/${job}`);
  const summary = page.getByTestId("pay-settings.current.supplements");
  await expect(summary).toContainText("6 rules");
  await summary.click();

  async function checkHolidayRates(setup: Locator, feature: "pay" | "admin") {
    const rates = setup.getByRole("button").filter({ hasText: "+100%" });
    await expect(rates).toHaveCount(2);
    for (const [title, time, included, excluded] of [
      ["Public holidays", "Entire shift", "Dec 25", "Dec 24"],
      ["Holiday eves", "From 15:00", "Dec 24", "Dec 25"],
    ]) {
      const row = rates.filter({ hasText: title });
      await expect(row).toContainText(time);
      await tap(setup, row);
      const details = await sheet(page, title);
      if (title === "Holiday eves") await shot(page, feature, "holiday-eve-dates");
      for (const year of years) await expect(details).toContainText(year);
      await expect(details).toContainText(included);
      await expect(details).not.toContainText(excluded);
      await tap(details, details.getByRole("button", { name: "Done" }));
      await expect(details).toBeHidden();
    }
  }

  const setup = await sheet(page, "Supplements");
  await shot(page, "pay", "holiday-supplements");
  await checkHolidayRates(setup, "pay");
  await page.goto(`/settings/admin/users?user=${userId}`);
  await checkHolidayRates(page.getByRole("main"), "admin");
});

test("add an evening supplement", async ({ page, accounts }) => {
  const user = await accounts.create();
  const jobId = await seedJob(accounts, user);
  await accounts.signIn(page, user);

  await openJob(page, "Harbor Cafe");
  const editor = await startChange(page, ["Supplements"]);
  await tap(editor, editor.getByRole("button", { name: "Add supplement" }));
  const rule = await sheet(page, "Add supplement");
  await tap(rule, rule.getByRole("button", { name: "Mon-Fri" }));
  await rule.getByRole("textbox", { name: "Value" }).fill("50");
  await shot(page, "pay", "supplement-rule");
  await tap(rule, rule.getByRole("button", { name: "Save" }));
  await expect(rule).toBeHidden();
  await shot(page, "pay", "supplements");
  await tap(editor, editor.getByRole("button", { name: "Save" }));
  await expect(editor).toBeHidden();

  const saved = (await snapshotsOf(accounts, user, jobId)).at(-1)!;
  expect(saved.supplements).toMatchObject({ rules: [{ days: [1, 2, 3, 4, 5], from: "18:00", to: "21:00", rate: 50 }] });
});

test("set overtime", async ({ page, accounts }) => {
  const user = await accounts.create();
  const jobId = await seedJob(accounts, user);
  await accounts.signIn(page, user);

  await openJob(page, "Harbor Cafe");
  const editor = await startChange(page, ["Overtime"]);
  await tap(editor, editor.getByRole("switch", { name: "Overtime" }));
  await editor.getByRole("textbox", { name: "Overtime after" }).fill("37.5");
  await shot(page, "pay", "overtime");
  await tap(editor, editor.getByRole("button", { name: "Save" }));
  await expect(editor).toBeHidden();

  const saved = (await snapshotsOf(accounts, user, jobId)).at(-1)!;
  expect(saved.overtime).toMatchObject({ enabled: true, weeklyThresholdHours: 37.5 });
});

// One tap saves the tax entry, the half-tax month and the new payday, all on the same job.
test("set a tax percentage, the half-tax month and a new payday", async ({ page, accounts }) => {
  const user = await accounts.create();
  const jobId = await seedJob(accounts, user);
  await accounts.signIn(page, user);

  await openJob(page, "Harbor Cafe");
  const editor = await startChange(page, ["Tax deduction", "Payday"]);
  await tap(editor, editor.getByRole("switch", { name: "Tax deduction" }));
  await editor.getByRole("textbox", { name: "Tax percentage" }).fill("30");
  await tap(editor, editor.getByText("November", { exact: true }));
  await shot(page, "pay", "tax");
  await tap(editor, editor.getByRole("group", { name: "New payday" }).getByRole("button").nth(19));
  await tap(editor, editor.getByRole("button", { name: "Save" }));
  await expect(editor).toBeHidden();

  const saved = (await snapshotsOf(accounts, user, jobId)).at(-1)!;
  expect(saved).toMatchObject({ tax_enabled: true, tax_percentage: 30 });
  expect(await jobOf(accounts, user, jobId)).toMatchObject({ half_tax_month: 11, payroll_day: 20 });
});

test("set break deduction", async ({ page, accounts }) => {
  const user = await accounts.create();
  const jobId = await seedJob(accounts, user);
  await accounts.signIn(page, user);

  await openJob(page, "Harbor Cafe");
  const editor = await startChange(page, ["Break deduction"]);
  await tap(editor, editor.getByRole("switch", { name: "Break deduction" }));
  await shot(page, "pay", "breaks");
  await tap(editor, editor.getByRole("button", { name: "Save" }));
  await expect(editor).toBeHidden();

  const saved = (await snapshotsOf(accounts, user, jobId)).at(-1)!;
  expect(saved.break_method).not.toBe("none");
});

test("change the pay period and the payday, then correct the payday", async ({ page, accounts }) => {
  const user = await accounts.create();
  const jobId = await seedJob(accounts, user);
  await accounts.signIn(page, user);

  await openJob(page, "Harbor Cafe");
  let editor = await startChange(page, ["Pay period"]);
  await tap(editor, editor.getByRole("radio", { name: "Monthly, starting on another day" }));
  await tap(editor, editor.getByRole("group", { name: "First day of the period" }).getByRole("button").nth(19));
  await shot(page, "pay", "pay-period");
  await tap(editor, editor.getByRole("button", { name: "Save" }));
  await expect(editor).toBeHidden();
  expect((await jobOf(accounts, user, jobId))?.pay_period).toMatchObject({ type: "monthly", startDay: 20 });

  editor = await startChange(page, ["Payday"]);
  await tap(editor, editor.getByRole("group", { name: "New payday" }).getByRole("button").nth(19));
  await shot(page, "pay", "payday-change");
  await tap(editor, editor.getByRole("button", { name: "Save" }));
  await expect(editor).toBeHidden();
  let job = await jobOf(accounts, user, jobId);
  expect(job?.payroll_day).toBe(20);

  await page.locator('[data-testid^="pay-history.period.payday-"]').first().click();
  const detail = await sheet(page, "Payday change");
  await shot(page, "pay", "payday-change-detail");
  // No row value is cut off with an ellipsis.
  const cutOff = await detail.locator(".truncate").evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent));
  expect(cutOff).toEqual([]);
  await tap(detail, detail.getByRole("button", { name: "Edit this change" }));
  const correction = await sheet(page, "Payday change");
  await tap(correction, correction.getByRole("group", { name: "Correct payday" }).getByRole("button").nth(24));
  await shot(page, "pay", "payday-correction");
  await tap(correction, correction.getByRole("button", { name: "Save" }));
  await expect(correction).toBeHidden();
  job = await jobOf(accounts, user, jobId);
  expect(job?.payroll_day).toBe(25);
});

test("a new payday keeps an earlier payday another device corrected while the editor was open", async ({ page, accounts }) => {
  const user = await accounts.create();
  const jobId = await seedJob(accounts, user);
  const [year, month] = today().split("-").map(Number);
  // Pay for work until the end of the month six months ago came on the 10th.
  const until = new Date(Date.UTC(year!, month! - 6, 0)).toISOString().slice(0, 10);
  const setHistory = async (payrollDay: number) => {
    const { revision } = (await jobOf(accounts, user, jobId))!;
    await accounts.seed(user, (convex, userId) =>
      convex.mutation(api.jobs.update, {
        id: jobId,
        expected_revision: revision,
        expected_user_id: userId,
        set: { payday_history: [{ until, payroll_day: payrollDay }] },
        payroll_revision: PAYROLL,
      }),
    );
  };
  await setHistory(10);
  await accounts.signIn(page, user);

  await openJob(page, "Harbor Cafe");
  const editor = await startChange(page, ["Payday"]);
  await setHistory(12);
  await expect(page.locator(`[data-testid="pay-history.period.payday-${until}"]`)).toContainText("12th → 15th");
  await tap(editor, editor.getByRole("group", { name: "New payday" }).getByRole("button").nth(19));
  await tap(editor, editor.getByRole("button", { name: "Save" }));
  await expect(editor).toBeHidden();

  const job = (await jobOf(accounts, user, jobId))!;
  expect(job.payroll_day).toBe(20);
  expect(job.payday_history).toContainEqual({ until, payroll_day: 12 });
});

test("a new pay period keeps a later pay period another device set while the editor was open", async ({ page, accounts }) => {
  const user = await accounts.create();
  const jobId = await seedJob(accounts, user);
  const twentieth: StoredPayPeriod = { type: "monthly", startDay: 20, payoutMonthOffset: 0 };
  const calendar = { period: CALENDAR_MONTH_PERIOD, periodHistory: [] };
  // The editor starts a new pay period with the first calendar month not yet paid on the 15th.
  const firstUnpaid = firstUnpaidWindow({ ...calendar, payrollDay: 15, paydayHistory: [] }, today());
  const [year, month] = firstUnpaid.start.split("-").map(Number);
  // The other device starts pay periods on the 20th from that month, and goes back to calendar months three months later.
  const backToCalendar = new Date(Date.UTC(year!, month! + 2, 19)).toISOString().slice(0, 10);
  const otherDevice = changingPayPeriod(changingPayPeriod(calendar, twentieth, addDays(firstUnpaid.start, -1)), CALENDAR_MONTH_PERIOD, backToCalendar);
  await accounts.signIn(page, user);

  await openJob(page, "Harbor Cafe");
  const editor = await startChange(page, ["Pay period"]);
  await tap(editor, editor.getByRole("radio", { name: "Monthly, starting on another day" }));
  await tap(editor, editor.getByRole("group", { name: "First day of the period" }).getByRole("button").nth(19));
  const { revision } = (await jobOf(accounts, user, jobId))!;
  await accounts.seed(user, (convex, userId) =>
    convex.mutation(api.jobs.update, {
      id: jobId,
      expected_revision: revision,
      expected_user_id: userId,
      set: { pay_period_history: otherDevice.periodHistory },
      payroll_revision: PAYROLL,
    }),
  );
  await expect(page.getByTestId("pay-settings.current.pay-period")).toContainText("From the 20th");
  await tap(editor, editor.getByRole("button", { name: "Save" }));
  await expect(editor).toBeHidden();

  expect((await jobOf(accounts, user, jobId))!.pay_period_history).toEqual(otherDevice.periodHistory);
});

test("renaming a job keeps the colour another device picked while the sheet was open", async ({ page, accounts }) => {
  const user = await accounts.create();
  const jobId = await seedJob(accounts, user);
  await accounts.signIn(page, user);

  await openJob(page, "Harbor Cafe");
  await page.getByRole("button", { name: "Edit job" }).click();
  const dialog = await sheet(page, "Edit job");
  const opened = (await jobOf(accounts, user, jobId))!;
  await accounts.seed(user, (convex, userId) =>
    convex.mutation(api.jobs.update, { id: jobId, expected_revision: opened.revision, expected_user_id: userId, set: { color: "#FF9500" }, payroll_revision: PAYROLL }),
  );
  await dialog.getByLabel("Job name").fill("Harbor Bistro");
  await tap(dialog, dialog.getByRole("button", { name: "Save" }));
  await expect(dialog).toBeHidden();

  const job = (await jobOf(accounts, user, jobId))!;
  expect([job.name, job.color]).toEqual(["Harbor Bistro", "#FF9500"]);
});

test("archive a job, then delete it with its history", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedJob(accounts, user);
  const second = await seedJob(accounts, user, "Night Library", { is_default: false, sort_order: 1 });
  await insertShifts(accounts, user, second, [addDays(today(), -1)]);
  await accounts.signIn(page, user);

  await page.goto("/settings/jobs");
  await expect(jobRow(page, "Night Library")).toBeVisible();
  await shot(page, "pay", "jobs-list");
  await page.getByRole("button", { name: "Actions for Night Library" }).click();
  await page.getByRole("menuitem", { name: "Archive job" }).click();
  await expect(jobRow(page, "Night Library")).toBeHidden();
  expect((await jobOf(accounts, user, second))?.archived_at).toBeTruthy();

  await page.getByRole("button", { name: /Archived/ }).click();
  await page.getByRole("button", { name: "Actions for Night Library" }).click();
  await page.getByRole("menuitem", { name: "Delete job and history" }).click();
  const confirm = await settled(page.getByRole("alertdialog"));
  await expect(confirm).toContainText("Shifts: 1");
  await confirm.getByRole("button", { name: "Delete job and history" }).click();
  await expect(page.getByText("Night Library")).toHaveCount(0);
  expect(await jobOf(accounts, user, second)).toBeUndefined();
});

test("a new job offers a currency and starts on the default job's payday", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedJob(accounts, user, "Harbor Cafe", { payroll_day: 20 });
  await accounts.signIn(page, user);

  await page.goto("/settings/jobs");
  await page.getByRole("button", { name: "Add another job" }).click();
  const dialog = await sheet(page, "Add another job");
  await dialog.getByLabel("Job name").fill("Dock Cafe");
  await expect(dialog.locator('button[aria-pressed="true"]')).toHaveAccessibleName(/20/);
  await tap(dialog, dialog.getByRole("button", { name: "Currency" }));
  const picker = await sheet(page, "Change currency");
  await tap(picker, picker.getByRole("radio", { name: "Euro (€)" }));
  await tap(dialog, dialog.getByRole("button", { name: "Continue" }));
  await sheet(page, "Choose your wage type");

  await expect.poll(async () => (await rows(accounts, user)).jobs.find((j) => j.name === "Dock Cafe")?.currency).toBe("€");
  expect((await rows(accounts, user)).jobs.find((j) => j.name === "Dock Cafe")?.payroll_day).toBe(20);
});

test("pay settings opened with a work date show the rates that applied then", async ({ page, accounts }) => {
  const user = await accounts.create();
  const jobId = await seedJob(accounts, user, "Harbor Cafe", { snapshot: { hourly_wage: 180 } });
  await accounts.seed(user, async (convex, userId) => {
    await convex.mutation(api.wageSnapshots.insert, {
      row: {
        id: randomUUID(),
        job_id: jobId,
        from_date: addDays(today(), -10),
        hourly_wage: 200,
        supplements: { rules: [] },
        overtime: {},
        break_enabled: false,
        break_method: "none",
        tax_enabled: false,
        tax_percentage: 0,
      },
      expected_user_id: userId,
      payroll_revision: PAYROLL,
    });
  });
  await accounts.signIn(page, user);

  await page.goto(`/settings/jobs/${jobId}?date=${addDays(today(), -30)}`);
  await expect(page.getByTestId("pay-settings.current.wage")).toContainText("180");
  await expect(page.getByRole("button", { name: "Today" })).toBeVisible();
  // Opened straight from its URL, as in a new tab, Back has no page to return to and goes to the jobs list.
  await page.getByRole("link", { name: "Back" }).click();
  await expect(heading(page, "Manage jobs")).toBeVisible();

  await page.goto(`/settings/jobs/${jobId}`);
  await expect(page.getByTestId("pay-settings.current.wage")).toContainText("200");
});

test("a two-weekly job's history leaves out its old paydays", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedJob(accounts, user);
  await accounts.signIn(page, user);

  await openJob(page, "Harbor Cafe");
  let editor = await startChange(page, ["Payday"]);
  await tap(editor, editor.getByRole("group", { name: "New payday" }).getByRole("button").nth(19));
  await tap(editor, editor.getByRole("button", { name: "Save" }));
  await expect(editor).toBeHidden();
  await expect(page.locator('[data-testid^="pay-history.period.payday-"]')).toHaveCount(1);

  editor = await startChange(page, ["Pay period"]);
  await tap(editor, editor.getByRole("radio", { name: "Every two weeks" }));
  await tap(editor, editor.getByRole("button", { name: "Save" }));
  await expect(editor).toBeHidden();
  await expect(page.locator('[data-testid^="pay-history.period.payday-"]')).toHaveCount(0);
});
