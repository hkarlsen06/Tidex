import { randomUUID } from "node:crypto";
import { expect, type Locator, type Page } from "@playwright/test";
import type { ConvexHttpClient } from "convex/browser";
import { api, isoWeek, shot, type TestUser, test } from "./fixtures";

const PAYROLL = "2026-11";

type Accounts = { seed: <T>(user: TestUser, run: (convex: ConvexHttpClient, id: string) => Promise<T>) => Promise<T> };
type Row = Record<string, unknown>;

const pad = (n: number) => String(n).padStart(2, "0");
const now = new Date();
const MONTH = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
const day = (d: number) => `${MONTH}-${pad(d)}`;
/** The first Monday of the month the screen opens on, which is also the first anchor date. */
const FIRST_MONDAY = day(1 + ((8 - new Date(now.getFullYear(), now.getMonth(), 1).getDay()) % 7));
const addDays = (date: string, days: number) => {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
};
const cell = (page: Page, date: string) => page.locator(`[data-date="${date}"]`);

/** A default job with pay set up. */
async function seedJob(accounts: Accounts, user: TestUser, extra?: (convex: ConvexHttpClient, userId: string, job: string) => Promise<void>) {
  return await accounts.seed(user, async (convex, userId) => {
    const job = randomUUID();
    await convex.mutation(api.jobs.insert, { row: { id: job, name: "Harbor Cafe", is_default: true }, expected_user_id: userId, payroll_revision: PAYROLL });
    await convex.mutation(api.wageSnapshots.insert, {
      row: { id: randomUUID(), job_id: job, hourly_wage: 200, supplements: { rules: [] }, overtime: {} },
      expected_user_id: userId,
      payroll_revision: PAYROLL,
    });
    await extra?.(convex, userId, job);
    return job;
  });
}

const list = (accounts: Accounts, user: TestUser, query: "userShifts" | "events" | "recurringShifts") =>
  accounts.seed(user, async (convex) => (await convex.query(api[query].list, { payroll_revision: PAYROLL })) as Row[]);

/** Types a time range into the two fields; four digits move on to the next field by themselves. */
async function typeTimes(page: Page, start: string, end: string) {
  await page.getByRole("textbox", { name: "Start" }).click();
  await page.keyboard.type(start);
  await page.keyboard.type(end);
  await page.getByRole("textbox", { name: "End" }).blur();
}

/** Waits until a sheet has stopped sliding in; a click on its buttons mid-animation can miss. */
async function settled(locator: Locator) {
  await expect(locator).toBeVisible();
  await locator.evaluate((el) =>
    Promise.race([
      Promise.allSettled(el.getAnimations({ subtree: true }).filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished)),
      new Promise((done) => setTimeout(done, 1500)),
    ]),
  );
}

const mode = (page: Page, name: "Single" | "Events" | "Fixed") => page.getByRole("radio", { name, exact: true }).click();

test("past shifts added together are celebrated once, with all of their pay", async ({ page, accounts }) => {
  await page.clock.setFixedTime(new Date(`${day(20)}T12:00:00`));
  const user = await accounts.create();
  await seedJob(accounts, user);
  await accounts.signIn(page, user);
  // The month's baseline is stored first, so the shifts that follow count as newly finished.
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith("celebration_state.")))).toBe(true);
  await page.goto("/add");
  await expect(cell(page, day(6))).toBeVisible();
  for (const d of [4, 5, 6]) await cell(page, day(d)).click();
  // Two digits and Enter are enough: Enter completes the hour and moves on.
  await page.getByRole("textbox", { name: "Start" }).click();
  await page.keyboard.type("10");
  await page.keyboard.press("Enter");
  await page.keyboard.type("14");
  await expect(cell(page, day(4))).toContainText("800");
  await page.getByTestId("add-submit").click();

  const sheet = page.getByTestId("celebration-sheet");
  await expect(sheet).toContainText("2,400 kr");
  await shot(page, "add", "celebration-batch");
});

test("single mode: three days, one time range, one shift per day, with the totals from the engine", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedJob(accounts, user);
  await accounts.signIn(page, user);
  await page.goto("/add");
  await expect(cell(page, day(10))).toBeVisible();
  // Mondays carry their ISO week number, a Monday of the month before included.
  await expect(cell(page, FIRST_MONDAY).getByTestId("week-number")).toHaveText(String(isoWeek(FIRST_MONDAY)));
  await expect(cell(page, addDays(FIRST_MONDAY, 1)).getByTestId("week-number")).toHaveCount(0);
  await expect(page.getByTestId("week-number").first()).toHaveText(String(isoWeek(day(1))));

  for (const d of [10, 11, 12]) await cell(page, day(d)).click();
  await typeTimes(page, "0800", "1600");
  await expect(page.getByTestId("add-totals").getByLabel("Total: 4,500 kr")).toBeVisible();
  await expect(page.getByTestId("add-totals-added")).toContainText("before tax");
  await shot(page, "add", "single");

  await page.getByTestId("add-submit").click();
  await expect
    .poll(async () => (await list(accounts, user, "userShifts")).map((s) => `${s.shift_date} ${s.start_time}-${s.end_time}`).sort())
    .toEqual([`${day(10)} 08:00-16:00`, `${day(11)} 08:00-16:00`, `${day(12)} 08:00-16:00`]);
  await expect(page).toHaveURL(/\/schedule/);
});

test("single mode: a day that overlaps a saved shift is marked and left out of the totals, and the form is kept for a reload", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedJob(accounts, user, async (convex, userId, job) => {
    await convex.mutation(api.userShifts.insert, {
      row: { id: randomUUID(), job_id: job, shift_date: day(10), start_time: "12:00", end_time: "20:00" },
      expected_user_id: userId,
      payroll_revision: PAYROLL,
    });
  });
  await accounts.signIn(page, user);
  await page.goto("/add");
  await cell(page, day(10)).click();
  await cell(page, day(11)).click();
  await typeTimes(page, "0800", "1600");
  await expect(cell(page, day(10))).toHaveAccessibleName(/Conflict/);
  await expect(cell(page, day(11))).not.toHaveAccessibleName(/Conflict/);

  // The form is saved to localStorage after a short debounce; reload only once it holds both times.
  await expect
    .poll(() => page.evaluate(() => Object.entries(localStorage).find(([k]) => k.startsWith("tidex.addShiftDraft."))?.[1] ?? ""))
    .toContain('"end":"16:00"');
  await page.reload();
  await expect(cell(page, day(11))).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("textbox", { name: "Start" })).toHaveValue("08:00");
});

test("recurring mode: every second week, with the day that is already taken saved as an exclusion", async ({ page, accounts }) => {
  const user = await accounts.create();
  const second = addDays(FIRST_MONDAY, 14);
  await seedJob(accounts, user, async (convex, userId, job) => {
    await convex.mutation(api.userShifts.insert, {
      row: { id: randomUUID(), job_id: job, shift_date: second, start_time: "10:00", end_time: "12:00" },
      expected_user_id: userId,
      payroll_revision: PAYROLL,
    });
  });
  // Nobody has answered the notification prompt; confirming the preview asks, as iOS does when the shift is saved.
  await page.addInitScript(() => {
    Object.defineProperty(Notification, "permission", { get: () => "default", configurable: true });
    (window as unknown as { asked: number }).asked = 0;
    PushManager.prototype.subscribe = async () => {
      (window as unknown as { asked: number }).asked++;
      throw new Error("dismissed");
    };
  });
  await accounts.signIn(page, user);
  await page.goto("/add");
  await mode(page, "Fixed");
  await cell(page, FIRST_MONDAY).click();
  await expect(page.getByTestId("weekday-chip")).toHaveCount(1);
  await typeTimes(page, "0800", "1600");
  await expect(page.getByRole("radio", { name: "Indefinite" })).toHaveAttribute("aria-checked", "true");
  await shot(page, "add", "recurring");

  await page.getByTestId("add-submit").click();
  const dialog = page.getByRole("dialog", { name: "Preview Shifts" });
  await settled(dialog);
  await expect(dialog.getByTestId("preview-title")).toHaveText("Recurring Shifts");
  await expect(dialog.getByTestId("preview-excluded")).toHaveText("1 excluded");
  await expect(dialog.getByTestId("preview-conflict")).toHaveCount(1);
  await expect(dialog.getByTestId("preview-conflict")).toContainText("08:00–16:00");
  await shot(page, "add", "recurring-preview");

  expect(await page.evaluate(() => (window as unknown as { asked: number }).asked)).toBe(0);
  await dialog.getByRole("button", { name: "Confirm" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { asked: number }).asked)).toBe(1);
  await expect.poll(async () => (await list(accounts, user, "recurringShifts")).length).toBe(1);
  const [pattern] = await list(accounts, user, "recurringShifts");
  expect(pattern).toMatchObject({
    start_time: expect.stringMatching(/^08:00/),
    end_time: expect.stringMatching(/^16:00/),
    repeat_interval_weeks: 1,
    selected_days: { "1": FIRST_MONDAY },
    exclusions: [second],
  });
  expect(pattern!.end_condition ?? null).toBeNull();
});

test("events: a timed event with a reminder, then an all-day range with one", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedJob(accounts, user);
  await accounts.signIn(page, user);
  await page.goto("/add");
  await mode(page, "Events");

  await page.getByLabel("Event", { exact: true }).fill("Dentist");
  await cell(page, day(15)).click();
  await typeTimes(page, "1000", "1100");
  await page.getByRole("button", { name: "Add reminder" }).click();
  const picker = page.getByRole("dialog", { name: "Add Time" });
  await settled(picker);
  await expect(picker).toContainText("1 hour before");
  await picker.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("reminder-row")).toHaveText("1 hour before");
  await shot(page, "add", "events");

  await page.getByTestId("add-submit").click();
  await expect.poll(async () => (await list(accounts, user, "events")).length).toBe(1);
  expect((await list(accounts, user, "events"))[0]).toMatchObject({
    note: "Dentist",
    is_all_day: false,
    start_date: day(15),
    end_date: day(15),
    start_time: "10:00",
    end_time: "11:00",
    notification_minutes_array: [60],
  });
  await expect(page).toHaveURL(/\/schedule/);
  await page.getByTestId("month-add-shift").and(page.getByRole("link", { name: "Add shift", exact: true })).click();
  await mode(page, "Events");
  await page.getByLabel("Event", { exact: true }).fill("Conference");
  await page.locator("label").filter({ hasText: "All day" }).click();
  await expect(page.getByRole("textbox", { name: "Start" })).toHaveCount(0);
  const today = day(now.getDate());
  const other = now.getDate() > 2 ? day(1) : day(28);
  await cell(page, other).click();
  const [first, last] = [today, other].sort();
  await page.getByRole("button", { name: "Add reminder" }).click();
  await settled(page.getByRole("dialog", { name: "Add Time" }));
  await page.getByRole("dialog", { name: "Add Time" }).getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("reminder-row")).toContainText("Same day");
  await page.getByTestId("add-submit").click();
  await expect.poll(async () => (await list(accounts, user, "events")).length).toBe(2);
  const allDay = (await list(accounts, user, "events")).find((e) => e.note === "Conference");
  expect(allDay).toMatchObject({ is_all_day: true, start_date: first, end_date: last, notification_minutes_array: [0], notification_anchor_time: "09:00" });
  expect(allDay!.start_time ?? null).toBeNull();
});

test("the + beside the month opens Add from Home and from Schedule", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedJob(accounts, user);
  await accounts.signIn(page, user);
  for (const path of ["/", "/schedule"]) {
    await page.goto(path);
    const add = page.getByTestId("month-add-shift").locator("visible=true");
    await expect(add).toHaveAccessibleName("Add shift");
    await expect(add).toHaveCount(1);
    await add.click();
    await expect(page).toHaveURL(/\/add$/);
    await expect(page.getByTestId("add-submit")).toBeVisible();
  }
});

test("the Add button lists what is missing", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedJob(accounts, user);
  await accounts.signIn(page, user);
  await page.goto("/add");
  await page.getByTestId("add-submit").click({ force: true });
  const dialog = page.getByRole("dialog", { name: "Complete required fields" });
  await settled(dialog);
  await expect(dialog.getByTestId("submit-requirements").getByRole("listitem")).toHaveText(["Select at least one date.", "Set both start and end time."]);
  await shot(page, "add", "requirements");
  await dialog.getByRole("button", { name: "OK" }).click();
  await expect(dialog).toBeHidden();

  await mode(page, "Events");
  await page.getByTestId("add-submit").click({ force: true });
  await settled(page.getByRole("dialog", { name: "Complete required fields" }));
  await expect(page.getByTestId("submit-requirements").getByRole("listitem")).toHaveText(["Set both start and end time.", "Add an event..."]);
});

test("settings: change a pattern's times and make it indefinite, then delete another", async ({ page, accounts }) => {
  const user = await accounts.create();
  const kept = randomUUID();
  const doomed = randomUUID();
  await seedJob(accounts, user, async (convex, userId, job) => {
    const insert = (id: string, anchor: string, start: string, ends: Row) =>
      convex.mutation(api.recurringShifts.insert, {
        row: { id, job_id: job, start_time: start, end_time: "16:00", repeat_interval_weeks: 1, selected_days: { "1": anchor }, exclusions: [addDays(anchor, 14)], ...ends },
        expected_user_id: userId,
        payroll_revision: PAYROLL,
      });
    await insert(kept, FIRST_MONDAY, "08:00", { end_condition: { type: "months", value: 6 } });
    await insert(doomed, addDays(FIRST_MONDAY, 1), "12:00", {});
  });
  await accounts.signIn(page, user);
  await page.goto("/settings/recurring");
  await expect(page.getByRole("heading", { level: 1, name: "Recurring shifts" })).toBeVisible();
  await expect(page.getByRole("button", { name: /08:00–16:00/ })).toContainText("every 2 weeks");
  await expect(page.getByRole("button", { name: /12:00–16:00/ })).toContainText("1 excluded");
  await shot(page, "add", "settings-recurring");

  await page.getByRole("button", { name: /08:00–16:00/ }).click();
  const editor = page.getByRole("dialog", { name: "Edit Recurring Shift" });
  await settled(editor);
  await expect(editor.getByRole("radio", { name: "Months" })).toHaveAttribute("aria-checked", "true");
  await expect(editor.getByRole("button", { name: "Save" })).toBeDisabled();
  await shot(page, "add", "recurring-editor");
  const start = editor.getByRole("textbox", { name: "Start" });
  await start.click();
  await start.press("ControlOrMeta+a");
  await page.keyboard.type("0900");
  await editor.getByRole("radio", { name: "Indefinite" }).click();
  await editor.getByRole("button", { name: "Save" }).click();
  await expect(editor).toBeHidden();
  await expect
    .poll(async () => (await list(accounts, user, "recurringShifts")).find((p) => p.id === kept))
    .toMatchObject({ start_time: "09:00", end_time: "16:00" });
  const saved = (await list(accounts, user, "recurringShifts")).find((p) => p.id === kept)!;
  expect(saved.end_condition ?? null).toBeNull();
  expect(saved.exclusions).toEqual([addDays(FIRST_MONDAY, 14)]);

  await page.getByRole("button", { name: /12:00–16:00/ }).click();
  await settled(page.getByRole("dialog", { name: "Edit Recurring Shift" }));
  await page.getByRole("button", { name: "Delete recurring shift" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("Delete Recurring Shift?");
  await confirm.getByRole("button", { name: "Delete", exact: true }).click();
  await expect.poll(async () => (await list(accounts, user, "recurringShifts")).map((p) => p.id)).toEqual([kept]);
  await expect(page.getByRole("button", { name: /12:00–16:00/ })).toHaveCount(0);
});

test("a smart-prompt push opens Add with its date picked, in that date's month", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedJob(accounts, user);
  await accounts.signIn(page, user);
  // The last day of next month, which the screen would not open on by itself.
  const target = addDays(`${MONTH}-28`, 35).slice(0, 8) + "20";
  await page.goto(`/add?date=${target}`);
  await expect(cell(page, target)).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/\/add$/);
});

test("a link with a mode and a date opens that mode on the day", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedJob(accounts, user);
  await accounts.signIn(page, user);
  const target = addDays(`${MONTH}-28`, 35).slice(0, 8) + "20";
  await page.goto(`/add?mode=event&date=${target}`);
  await expect(page.getByRole("radio", { name: "Events", exact: true })).toBeChecked();
  await expect(cell(page, target)).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/\/add$/);
});

test("on a phone the form scrolls clear of the controls docked over the tab bar", async ({ page, accounts }, info) => {
  test.skip(info.project.name !== "phone", "Only a phone docks Add's controls over the tab bar.");
  const user = await accounts.create();
  await seedJob(accounts, user);
  await accounts.signIn(page, user);
  // A short screen, so every mode's form runs under the dock before it is scrolled.
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/add");
  for (const name of ["Single", "Events", "Fixed"] as const) {
    await mode(page, name);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect
      .poll(async () => {
        const end = (await page.getByTestId("add-dock-room").boundingBox())!.y;
        const dock = (await page.getByTestId("add-submit").boundingBox())!.y;
        return dock - end;
      }, { message: `${name}: the form's end clears the dock` })
      .toBeGreaterThanOrEqual(0);
  }
});

test("Back on a phone returns to the screen Add was opened from, or Home when Add was the first", async ({ page, accounts }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 768, "the sidebar is the way back from 768 px");
  const user = await accounts.create();
  await seedJob(accounts, user);
  await accounts.signIn(page, user);
  await page.goto("/stats");
  await page.getByTestId("stats-first-shift").click();
  await expect(page.getByRole("radio", { name: "Single", exact: true })).toBeChecked();
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await expect(page).toHaveURL(/\/stats$/);

  await page.goto("/add");
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
});
