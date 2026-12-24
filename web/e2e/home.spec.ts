import { randomUUID } from "node:crypto";
import type { Locator, Page } from "@playwright/test";
import type { ConvexHttpClient } from "convex/browser";
import { api, expect, settleForShot, shot, type TestUser, test } from "./fixtures";

const PAYROLL_REVISION = "2026-11";
const ZONE = "Europe/Oslo";
const WAGE = 200;

test.use({ timezoneId: ZONE });

/** Today in Oslo as numbers, and the minutes since local midnight. */
function osloNow() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value]),
  );
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day), minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

const ymd = (year: number, month: number, day: number) => {
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.toISOString().slice(0, 10);
};

/**
 * Holds the browser on the 10th of this month at noon and returns that day. Payday on the 28th
 * can move back to the 24th, and on the day itself the payday sheet covers Home, so the payout
 * tests run on a day that is never one.
 */
async function pinBeforePayday(page: Page) {
  const { year, month } = osloNow();
  await page.clock.setFixedTime(new Date(`${ymd(year, month, 10)}T12:00:00`));
  return { year, month, day: 10 };
}
const monthsBack = (year: number, month: number, n: number) => {
  const d = new Date(Date.UTC(year, month - 1 - n, 1));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
};
const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** "3,200" in any grouping the app's locale uses. */
const amount = (value: number) => new RegExp(String(value).replace(/\B(?=(\d{3})+(?!\d))/g, "[,.\\s\\u00a0\\u202f]?"));

type Shift = { date: string; start: string; end: string };

/** A job paying 200 kr an hour without tax, and its shifts. */
async function seed(
  accounts: { seed: <T>(user: TestUser, run: (convex: ConvexHttpClient, id: string) => Promise<T>) => Promise<T> },
  user: TestUser,
  { shifts = [], payrollDay }: { shifts?: Shift[]; payrollDay?: number } = {},
) {
  return accounts.seed(user, async (convex, userId) => {
    const base = { expected_user_id: userId, payroll_revision: PAYROLL_REVISION };
    const jobId = randomUUID();
    await convex.mutation(api.jobs.insert, {
      ...base,
      row: { id: jobId, name: "Harbor Café", color: "#3B82F6", is_default: true, sort_order: 0, currency: "kr", ...(payrollDay ? { payroll_day: payrollDay } : {}) },
    });
    await convex.mutation(api.wageSnapshots.insert, {
      ...base,
      row: { id: randomUUID(), job_id: jobId, hourly_wage: WAGE, supplements: { rules: [] }, overtime: { enabled: false, weeklyThresholdHours: 40, rules: [] }, tax_enabled: false },
    });
    for (const shift of shifts) {
      await convex.mutation(api.userShifts.insert, {
        ...base,
        row: { id: randomUUID(), job_id: jobId, shift_date: shift.date, start_time: shift.start, end_time: shift.end },
      });
    }
    return { userId, jobId };
  });
}

/** Waits until a sheet has stopped moving, so a click lands where it is drawn. */
async function settled(locator: Locator) {
  await expect(locator).toBeVisible();
  let previous = "";
  await expect
    .poll(
      async () => {
        const box = JSON.stringify(await locator.boundingBox());
        const still = box === previous;
        previous = box;
        return still;
      },
      { intervals: [200], timeout: 10_000 },
    )
    .toBe(true);
}

const dialog = (page: Page, name: string) => page.getByRole("dialog", { name });

/** Closes the shift celebration if a just-finished shift brought it up. */
async function dismissCelebration(page: Page) {
  const sheet = page.getByTestId("celebration-sheet");
  if (await sheet.isVisible().catch(() => false)) {
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(sheet).toBeHidden();
  }
}

test("the total card shows the month's pay and follows the month pager", async ({ page, accounts }) => {
  const user = await accounts.create();
  const now = osloNow();
  const last = monthsBack(now.year, now.month, 1);
  const earlier = monthsBack(now.year, now.month, 2);
  await seed(accounts, user, {
    shifts: [
      // Five hours or less, so no unpaid break comes off.
      { date: ymd(last.year, last.month, 10), start: "08:00", end: "13:00" },
      { date: ymd(last.year, last.month, 11), start: "08:00", end: "13:00" },
      { date: ymd(earlier.year, earlier.month, 10), start: "08:00", end: "12:00" },
    ],
  });
  await accounts.signIn(page, user);
  await page.goto("/");

  const total = page.getByTestId("home-total");
  await expect(page.getByRole("button", { name: "Clock in" })).toBeEnabled();
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(total).toContainText(amount(2 * 5 * WAGE));
  await expect(total).toContainText("2 shifts");
  await shot(page, "home", "with-data");

  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(total).toContainText(amount(4 * WAGE));
  await page.getByRole("button", { name: "Next month" }).click();
  await expect(total).toContainText(amount(2 * 5 * WAGE));
});

test("a job without shifts asks for the first one", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seed(accounts, user);
  await accounts.signIn(page, user);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Add your first shift" })).toBeVisible();
  // The card's link, not the + beside the month, which has the same name.
  await expect(page.getByRole("link", { name: "Add shift" }).filter({ hasText: "Add shift" })).toHaveAttribute("href", "/add");
  await shot(page, "home", "empty");
});

test("a demo shift built before sign-in is offered on Home and pre-fills Add", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seed(accounts, user);
  const now = osloNow();
  const date = ymd(now.year, now.month, 28);
  // Once per tab, so the shift moved into the Add draft does not come back on the next load.
  await page.addInitScript((shift) => {
    if (sessionStorage.getItem("test.carried")) return;
    sessionStorage.setItem("test.carried", "1");
    localStorage.setItem("preAuthSimulatorShift", JSON.stringify(shift));
  }, { dates: [date], startTime: "16:00", endTime: "21:00" });
  await accounts.signIn(page, user);
  await page.goto("/");
  await expect(page.getByText(/The shift you tried before signing up, .*16:00–21:00, isn't saved yet\./)).toBeVisible();
  await page.getByRole("link", { name: "Add the shift" }).click();
  await expect(page).toHaveURL(/\/add$/);
  await expect(page.getByRole("textbox", { name: "Start" })).toHaveValue("16:00");
  await expect(page.getByRole("textbox", { name: "End" })).toHaveValue("21:00");
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Add your first shift" })).toBeVisible();
  await expect(page.getByText(/isn't saved yet/)).toHaveCount(0);
});

test("clock in survives a reload, and clock out saves the reviewed shift", async ({ page, accounts }) => {
  const now = osloNow();
  // The clocked shift must start today, so the test needs some of the day behind it.
  // A multiple of three minutes pays whole kroner at 200 kr an hour, as the total shows them.
  const minutes = Math.min(120, now.minutes - 5) - (Math.min(120, now.minutes - 5) % 3);
  test.skip(minutes < 30, "too close to midnight in Oslo");
  const user = await accounts.create();
  const { userId } = await seed(accounts, user);
  await accounts.signIn(page, user);
  await page.goto("/");

  await page.getByRole("button", { name: "Clock in" }).click();
  await expect(page.getByText("In progress")).toBeVisible();
  await expect(page.getByRole("button", { name: "Clock in" })).toBeDisabled();
  await expect(page).toHaveTitle(/Clocked in/);
  await shot(page, "home", "clocked-in");

  // Move the clock-in back so the shift has a length worth paying.
  const key = `dashboard.clock.temporary-session.${userId}`;
  await page.evaluate(
    ([key, minutes]) => {
      const session = JSON.parse(localStorage.getItem(key as string)!);
      session.startedAt -= (minutes as number) * 60_000;
      localStorage.setItem(key as string, JSON.stringify(session));
    },
    [key, minutes] as const,
  );
  await page.reload();
  await expect(page.getByText("In progress")).toBeVisible();

  await page.getByRole("button", { name: "Clock out" }).click();
  const review = dialog(page, "Review shift");
  await settled(review);
  const hours = Math.floor(minutes / 60);
  await expect(review).toContainText(hours > 0 ? `${hours} hr` : `${minutes} min`);
  await shot(page, "home", "clock-out-review");
  await review.getByRole("button", { name: "Save" }).click();
  await expect(review).toBeHidden();
  await dismissCelebration(page);

  await expect(page.getByRole("button", { name: "Clock in" })).toBeEnabled();
  await expect(page.getByText("In progress")).toBeHidden();
  expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBeNull();
  // Clocking in and out can straddle a minute, which the saved times round to.
  const paid = (m: number) => amount(Math.round((m * WAGE) / 60)).source;
  await expect(page.getByTestId("home-total")).toContainText(new RegExp(`${paid(minutes)}|${paid(minutes + 1)}`));
  await expect(page).not.toHaveTitle(/Clocked in/);
});

test("a clock-in from the day before saves its time up to a stored shift that takes over", async ({ page, accounts }) => {
  const now = osloNow();
  test.skip(now.minutes < 30 || now.minutes > 1380, "too close to midnight in Oslo");
  const user = await accounts.create();
  const today = ymd(now.year, now.month, now.day);
  const yesterday = ymd(now.year, now.month, now.day - 1);
  const running = { id: randomUUID(), start_time: "00:00", end_time: hhmm(now.minutes + 40) };
  const { userId, jobId } = await seed(accounts, user);
  await accounts.seed(user, (convex) =>
    convex.mutation(api.userShifts.insert, {
      expected_user_id: userId,
      payroll_revision: PAYROLL_REVISION,
      row: { ...running, job_id: jobId, shift_date: today },
    }),
  );
  await accounts.signIn(page, user);
  await page.goto("/");
  await expect(page.getByText("In progress")).toBeVisible();

  // Clocked in at 23:30 yesterday and never out, in this browser.
  const sessionId = randomUUID();
  const key = `dashboard.clock.temporary-session.${userId}`;
  await page.evaluate(
    ([key, id, userId, jobId, year, month, day]) => {
      const startedAt = new Date(year, month - 1, day, 0, -30).getTime();
      localStorage.setItem(key, JSON.stringify({ id, userId, jobId, startedAt, createdAt: startedAt }));
    },
    [key, sessionId, userId, jobId, now.year, now.month, now.day] as const,
  );
  await page.reload();

  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), key)).toBeNull();
  await expect(page.getByText("In progress")).toBeVisible();
  type Row = { id: string; shift_date: string; start_time: string; end_time: string };
  const shifts = (await accounts.seed(user, (convex) => convex.query(api.userShifts.list, { payroll_revision: PAYROLL_REVISION }))) as Row[];
  // The half hour before the stored shift is its own shift; nothing overlaps it.
  expect(shifts.map((s) => [s.id, `${s.shift_date} ${s.start_time}-${s.end_time}`])).toEqual([
    [sessionId, `${yesterday} 23:30-24:00`],
    [running.id, `${today} 00:00-${running.end_time}`],
  ]);
});

test("a clock-in on another job saves its time on that job when a shift takes over", async ({ page, accounts }) => {
  const now = osloNow();
  test.skip(now.minutes < 60 || now.minutes > 1380, "too close to midnight in Oslo");
  const user = await accounts.create();
  const today = ymd(now.year, now.month, now.day);
  const { userId, jobId } = await seed(accounts, user);
  const libraryId = randomUUID();
  const running = { id: randomUUID(), start_time: hhmm(now.minutes - 30), end_time: hhmm(now.minutes + 40) };
  await accounts.seed(user, async (convex) => {
    const base = { expected_user_id: userId, payroll_revision: PAYROLL_REVISION };
    await convex.mutation(api.jobs.insert, {
      ...base,
      row: { id: libraryId, name: "Night Library", color: "#A855F7", is_default: false, sort_order: 1, currency: "kr" },
    });
    await convex.mutation(api.userShifts.insert, { ...base, row: { ...running, job_id: libraryId, shift_date: today } });
  });
  await accounts.signIn(page, user);
  await page.goto("/");
  await expect(page.getByText("In progress")).toBeVisible();

  // Clocked in on Harbor Café half an hour before the Night Library shift began.
  const sessionId = randomUUID();
  const key = `dashboard.clock.temporary-session.${userId}`;
  await page.evaluate(
    ([key, id, userId, jobId, year, month, day, minutes]) => {
      const startedAt = new Date(year, month - 1, day, 0, minutes).getTime();
      localStorage.setItem(key, JSON.stringify({ id, userId, jobId, startedAt, createdAt: startedAt }));
    },
    [key, sessionId, userId, jobId, now.year, now.month, now.day, now.minutes - 60] as const,
  );
  await page.reload();

  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), key)).toBeNull();
  type Row = { id: string; job_id: string; shift_date: string; start_time: string; end_time: string };
  const shifts = (await accounts.seed(user, (convex) => convex.query(api.userShifts.list, { payroll_revision: PAYROLL_REVISION }))) as Row[];
  // The Café's half hour stays the Café's, and the Library shift keeps its start.
  expect(shifts.map((s) => [s.id, s.job_id, `${s.shift_date} ${s.start_time}-${s.end_time}`])).toEqual([
    [sessionId, jobId, `${today} ${hhmm(now.minutes - 60)}-${running.start_time}`],
    [running.id, libraryId, `${today} ${running.start_time}-${running.end_time}`],
  ]);
});

test("Save in Clock Out Review says so when a stored shift took the clock-in over first", async ({ page, accounts }) => {
  const now = osloNow();
  test.skip(now.minutes < 90 || now.minutes > 1380, "too close to midnight in Oslo");
  const user = await accounts.create();
  const today = ymd(now.year, now.month, now.day);
  const { userId, jobId } = await seed(accounts, user);
  const running = { id: randomUUID(), start_time: hhmm(now.minutes - 30), end_time: hhmm(now.minutes + 40) };
  await accounts.seed(user, (convex) =>
    convex.mutation(api.userShifts.insert, {
      expected_user_id: userId,
      payroll_revision: PAYROLL_REVISION,
      row: { ...running, job_id: jobId, shift_date: today },
    }),
  );
  await accounts.signIn(page, user);
  // Once `hold` is set, the hand-over's write waits in the browser until the test sends it.
  let hold = false;
  const handOver: { send?: () => void } = {};
  await page.routeWebSocket(/\/api\/.*sync/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((message) => {
      if (hold && String(message).includes("userShifts:update")) {
        hold = false;
        handOver.send = () => server.send(message);
        return;
      }
      server.send(message);
    });
    server.onMessage((message) => ws.send(message));
  });
  await page.goto("/");
  await expect(page.getByText("In progress")).toBeVisible();

  // Clocked in on the same job an hour ago, before the stored shift began.
  const sessionId = randomUUID();
  const key = `dashboard.clock.temporary-session.${userId}`;
  await page.evaluate(
    ([key, id, userId, jobId, year, month, day, minutes]) => {
      const startedAt = new Date(year, month - 1, day, 0, minutes).getTime();
      localStorage.setItem(key, JSON.stringify({ id, userId, jobId, startedAt, createdAt: startedAt }));
    },
    [key, sessionId, userId, jobId, now.year, now.month, now.day, now.minutes - 60] as const,
  );
  hold = true;
  await page.reload();
  await expect.poll(() => handOver.send !== undefined).toBe(true);

  // Save waits for the hand-over, which lands once Save is pressed.
  await page.getByRole("button", { name: "Clock out" }).click();
  const review = dialog(page, "Review shift");
  await settled(review);
  await review.getByRole("button", { name: "Save" }).click();
  handOver.send!();
  await expect(review).toBeHidden();
  // The toast, not the screen reader's copy of it.
  const toasts = page.getByRole("region", { name: "Notifications" });
  await expect(toasts.getByText(/This clock-in had already ended, so the times you reviewed weren't saved\./)).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBeNull();

  type Row = { id: string; shift_date: string; start_time: string; end_time: string };
  const shifts = (await accounts.seed(user, (convex) => convex.query(api.userShifts.list, { payroll_revision: PAYROLL_REVISION }))) as Row[];
  // The stored shift took the clock-in's start; the review saved nothing beside it.
  expect(shifts.map((s) => [s.id, `${s.shift_date} ${s.start_time}-${s.end_time}`])).toEqual([
    [running.id, `${today} ${hhmm(now.minutes - 60)}-${running.end_time}`],
  ]);
});

test("the payout card opens its details, and an adjustment changes the payout", async ({ page, accounts }) => {
  const now = await pinBeforePayday(page);
  // Payday on the 28th: before it, the next payout pays last month; after it, this month.
  const paysLastMonth = now.day <= 24;
  const payMonth = paysLastMonth ? monthsBack(now.year, now.month, 1) : { year: now.year, month: now.month };
  const user = await accounts.create();
  await seed(accounts, user, {
    payrollDay: 28,
    shifts: [
      { date: ymd(payMonth.year, payMonth.month, 2), start: "08:00", end: "13:00" },
      { date: ymd(payMonth.year, payMonth.month, 3), start: "08:00", end: "13:00" },
    ],
  });
  await accounts.signIn(page, user);
  await page.goto("/");

  const card = page.getByTestId("home-payroll-card").locator("..");
  // One job: the card has the plain title, not workplace badges.
  await expect(card).toContainText("Next payout");
  await expect(card).toContainText(amount(2 * 5 * WAGE));

  await page.getByTestId("home-payroll-card").click();
  const details = dialog(page, "Payout details");
  await settled(details);
  await expect(details.getByText("Base Pay")).toBeVisible();
  await expect(details).toContainText(amount(2 * 5 * WAGE));
  await shot(page, "home", "payout-details");

  // Adjustment groups start collapsed, as on iOS.
  await details.getByRole("button", { name: /^Adjustments/ }).click();
  await settled(details);
  await details.getByRole("button", { name: "Add adjustment" }).click();
  const form = page.getByRole("dialog").filter({ has: page.getByTestId("payroll-adjustment.amount") });
  await settled(form);
  await form.getByTestId("payroll-adjustment.description").fill("Holiday bonus");
  await form.getByTestId("payroll-adjustment.amount").fill("500");
  await shot(page, "home", "adjustment-form");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form).toBeHidden();

  await expect(details).toContainText("Holiday bonus");
  await expect(details).toContainText(amount(2 * 5 * WAGE + 500));
  await details.getByRole("button", { name: "Done" }).first().click();
  await expect(details).toBeHidden();
  await expect(card).toContainText(amount(2 * 5 * WAGE + 500));
});

test("editing an adjustment keeps its job and payment day", async ({ page, accounts }) => {
  const now = await pinBeforePayday(page);
  const payMonth = now.day <= 24 ? monthsBack(now.year, now.month, 1) : { year: now.year, month: now.month };
  const payoutMonth = monthsBack(payMonth.year, payMonth.month, -1);
  const user = await accounts.create();
  const { userId } = await seed(accounts, user, { payrollDay: 28, shifts: [{ date: ymd(payMonth.year, payMonth.month, 2), start: "08:00", end: "13:00" }] });
  // No specific job, paid on the 10th: the payout on the 28th lists it under the default job.
  const paidOn = ymd(payoutMonth.year, payoutMonth.month, 10);
  const adjustmentId = randomUUID();
  await accounts.seed(user, (convex) =>
    convex.mutation(api.payrollAdjustments.insert, {
      expected_user_id: userId,
      payroll_revision: PAYROLL_REVISION,
      row: { id: adjustmentId, amount: 500, currency: "kr", category: "bonus", tax_treatment: "net_manual", description: "Bonus", payout_date: paidOn },
    }),
  );
  await accounts.signIn(page, user);
  await page.goto("/");

  await page.getByTestId("home-payroll-card").click();
  const details = dialog(page, "Payout details");
  await settled(details);
  await details.getByRole("button", { name: /^Adjustments/ }).click();
  await settled(details);
  await details.getByTestId("payout-details-adjustment").click();
  const form = page.getByRole("dialog").filter({ has: page.getByTestId("payroll-adjustment.amount") });
  await settled(form);
  await form.getByTestId("payroll-adjustment.description").fill("Holiday bonus");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form).toBeHidden();
  await expect(details).toContainText("Holiday bonus");

  const saved = await accounts.seed(user, async (convex) => {
    const rows = (await convex.query(api.payrollAdjustments.list, { payroll_revision: PAYROLL_REVISION })) as { id: string; job_id?: string; payout_date: string }[];
    return rows.find((row) => row.id === adjustmentId)!;
  });
  expect(saved.job_id).toBeUndefined();
  expect(saved.payout_date).toBe(paidOn);
});

test("an adjustment in another currency stays apart from the job's pay", async ({ page, accounts }) => {
  const now = await pinBeforePayday(page);
  const payMonth = now.day <= 24 ? monthsBack(now.year, now.month, 1) : { year: now.year, month: now.month };
  const payoutMonth = monthsBack(payMonth.year, payMonth.month, -1);
  const user = await accounts.create();
  const { userId } = await seed(accounts, user, {
    payrollDay: 28,
    shifts: [
      { date: ymd(payMonth.year, payMonth.month, 2), start: "08:00", end: "13:00" },
      { date: ymd(payMonth.year, payMonth.month, 3), start: "08:00", end: "13:00" },
    ],
  });
  // No specific job: it follows the default job, which pays in kroner.
  await accounts.seed(user, (convex) =>
    convex.mutation(api.payrollAdjustments.insert, {
      expected_user_id: userId,
      payroll_revision: PAYROLL_REVISION,
      row: { id: randomUUID(), amount: 50, currency: "$", category: "bonus", tax_treatment: "net_manual", description: "Tips", payout_date: ymd(payoutMonth.year, payoutMonth.month, 10) },
    }),
  );
  await accounts.signIn(page, user);
  await page.goto("/");

  const card = page.getByTestId("home-payroll-card").locator("..");
  await expect(card).toContainText(amount(2 * 5 * WAGE));
  await expect(card).toContainText(/\+ \$50/);
  await expect(card).not.toContainText(amount(2 * 5 * WAGE + 50));

  await page.getByTestId("home-payroll-card").click();
  const details = dialog(page, "Payout details");
  await settled(details);
  await expect(details.getByTestId("payout-details-section")).toHaveCount(2);
  const totals = details.getByTestId("payout-total");
  await expect(totals).toHaveCount(2);
  await expect(totals.nth(0)).toContainText(amount(2 * 5 * WAGE));
  await expect(totals.nth(1)).toContainText(/\$50/);
  await shot(page, "home", "payout-details-other-currency");
});

test("a just-finished shift is celebrated once", async ({ page, accounts }) => {
  const now = osloNow();
  test.skip(now.minutes < 70, "too close to midnight in Oslo");
  const user = await accounts.create();
  const shift = { date: ymd(now.year, now.month, now.day), start: hhmm(now.minutes - 65), end: hhmm(now.minutes - 5) };
  const { userId } = await seed(accounts, user, { shifts: [shift] });
  // The last check saw nothing finished this month, so the shift above counts as new.
  await page.addInitScript(
    ([key]) => {
      if (localStorage.getItem(key) === null) {
        localStorage.setItem(key, JSON.stringify({ lastDisplayValue: 0, completedShiftIds: [], displayTaxEnabled: false }));
      }
    },
    [`celebration_state.${userId}.${now.year}.${now.month}`],
  );
  await accounts.signIn(page, user);
  await page.goto("/");

  const sheet = page.getByTestId("celebration-sheet");
  await expect(sheet).toBeVisible();
  await expect(page.getByRole("dialog").filter({ has: sheet })).toContainText("You've earned");
  await settled(sheet);
  // The finished shift comes in after the count-up.
  await expect(sheet).toContainText(`${shift.start}–${shift.end}`);
  await expect(sheet).toContainText(amount(WAGE));
  await settleForShot(page, 500);
  await shot(page, "home", "celebration");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(sheet).toBeHidden();

  await page.reload();
  await expect(page.getByTestId("home-total")).toContainText(amount(WAGE));
  await page.waitForTimeout(1500);
  await expect(sheet).toBeHidden();
});

test("the featured event and shift cards open their details", async ({ page, accounts }) => {
  const user = await accounts.create();
  const now = osloNow();
  const last = monthsBack(now.year, now.month, 1);
  const today = ymd(now.year, now.month, now.day);
  const { userId } = await seed(accounts, user, { shifts: [{ date: ymd(last.year, last.month, 10), start: "08:00", end: "13:00" }] });
  await accounts.seed(user, async (convex) => {
    await convex.mutation(api.events.insert, {
      expected_user_id: userId,
      payroll_revision: PAYROLL_REVISION,
      row: { id: randomUUID(), note: "Staff party", is_all_day: true, start_date: today, end_date: today },
    });
  });
  await accounts.signIn(page, user);
  await page.goto("/");

  // This month has only the event, so it is the featured card.
  await page.getByRole("button", { name: /Staff party/ }).click();
  const event = dialog(page, "Event");
  await settled(event);
  await expect(event).toContainText("Staff party");
  await shot(page, "home", "event-details");
  await page.keyboard.press("Escape");
  await expect(event).toBeHidden();

  // Last month shows its best shift.
  await page.getByRole("button", { name: "Previous month" }).click();
  await page.getByRole("button", { name: /Best shift/ }).click();
  const details = dialog(page, "Shift Details");
  await settled(details);
  await expect(details).toContainText(amount(5 * WAGE));
  await shot(page, "home", "shift-details");

  // Home has no copy or move, so the sheet gets a plain share button that asks where the shift goes.
  await details.getByRole("button", { name: "Share Shift" }).click();
  const destination = page.getByRole("dialog", { name: "Share Shift" }).filter({ hasText: "Send to chat" });
  await settled(destination);
  await expect(destination.getByRole("button", { name: "Send to chat" })).toBeVisible();
  await destination.getByRole("button", { name: "Share as image" }).click();
  const image = page.getByTestId("share-shift");
  await expect(image.getByRole("button", { name: "Show earnings" })).toBeEnabled();
});

test("a running shift with the clock buttons hidden offers Details or Shift is over", async ({ page, accounts }) => {
  const now = osloNow();
  test.skip(now.minutes < 30 || now.minutes > 1380, "too close to midnight in Oslo");
  const user = await accounts.create();
  const today = ymd(now.year, now.month, now.day);
  const { userId, jobId } = await seed(accounts, user);
  await accounts.seed(user, async (convex) => {
    await convex.mutation(api.userShifts.insert, {
      expected_user_id: userId,
      payroll_revision: PAYROLL_REVISION,
      row: { id: randomUUID(), job_id: jobId, shift_date: today, start_time: hhmm(now.minutes - 20), end_time: hhmm(now.minutes + 40) },
    });
    // A new account has no settings row until something writes one.
    const saved = await convex.mutation(api.userSettings.insert, {
      expected_user_id: userId,
      row: { monthly_goal: 20000, payroll_day: 15, currency: "kr", default_shifts_view: "calendar", last_active: new Date().toISOString(), show_dashboard_clock_buttons: false },
    });
    expect(saved.status).toBe("ok");
  });
  await accounts.signIn(page, user);
  await page.goto("/");

  await expect(page.getByRole("button", { name: "Clock in" })).toBeHidden();
  const card = page.getByRole("button", { name: /In progress/ });
  await card.click();
  const actions = dialog(page, "In progress");
  await settled(actions);
  await shot(page, "home", "running-shift-actions");
  await actions.getByRole("button", { name: "Details" }).click();
  const details = dialog(page, "Shift Details");
  await settled(details);
  await page.keyboard.press("Escape");
  await expect(details).toBeHidden();

  await card.click();
  await settled(actions);
  await actions.getByRole("button", { name: "Shift is over" }).click();
  await expect(actions).toBeHidden();
  await expect(page.getByText("In progress")).toBeHidden();
  await dismissCelebration(page);
});

test("Shift is over ends the featured recurring shift, not an overlapping stored one", async ({ page, accounts }) => {
  const now = osloNow();
  test.skip(now.minutes < 30 || now.minutes > 1380, "too close to midnight in Oslo");
  const user = await accounts.create();
  const today = ymd(now.year, now.month, now.day);
  const ruleId = randomUUID();
  const stored = { id: randomUUID(), start_time: hhmm(now.minutes - 10), end_time: hhmm(now.minutes + 50) };
  const { userId, jobId } = await seed(accounts, user);
  await accounts.seed(user, async (convex) => {
    const base = { expected_user_id: userId, payroll_revision: PAYROLL_REVISION };
    // Both run now. Home features the one that started first, the recurring one.
    await convex.mutation(api.recurringShifts.insert, {
      ...base,
      row: {
        id: ruleId,
        job_id: jobId,
        start_time: hhmm(now.minutes - 20),
        end_time: hhmm(now.minutes + 40),
        repeat_interval_weeks: 1,
        selected_days: { [String(new Date(`${today}T12:00:00Z`).getUTCDay())]: today },
        end_condition: { type: "end_date", date: today },
        exclusions: [],
      },
    });
    await convex.mutation(api.userShifts.insert, { ...base, row: { ...stored, job_id: jobId, shift_date: today } });
    const saved = await convex.mutation(api.userSettings.insert, {
      expected_user_id: userId,
      row: { monthly_goal: 20000, payroll_day: 15, currency: "kr", default_shifts_view: "calendar", last_active: new Date().toISOString(), show_dashboard_clock_buttons: false },
    });
    expect(saved.status).toBe("ok");
  });
  await accounts.signIn(page, user);
  await page.goto("/");

  await page.getByRole("button", { name: /In progress/ }).click();
  const actions = dialog(page, "In progress");
  await settled(actions);
  await actions.getByRole("button", { name: "Shift is over" }).click();
  await expect(actions).toBeHidden();

  type Row = { id: string; shift_date?: string; start_time: string; end_time: string; exclusions?: string[] };
  const rows = () =>
    accounts.seed(user, async (convex) => ({
      shifts: (await convex.query(api.userShifts.list, { payroll_revision: PAYROLL_REVISION })) as Row[],
      rules: (await convex.query(api.recurringShifts.list, { payroll_revision: PAYROLL_REVISION })) as Row[],
    }));
  await expect.poll(async () => (await rows()).rules.find((r) => r.id === ruleId)?.exclusions).toEqual([today]);
  const { shifts } = await rows();
  expect(shifts.find((s) => s.id === stored.id)).toMatchObject({ start_time: stored.start_time, end_time: stored.end_time });
  expect(shifts.find((s) => s.id !== stored.id)).toMatchObject({ shift_date: today, start_time: hhmm(now.minutes - 20) });
});

test("Clock out on a recurring shift another device just moved uses the pattern's times, or refuses one that has ended", async ({ page, accounts }) => {
  const now = osloNow();
  test.skip(now.minutes < 60 || now.minutes > 1380, "too close to midnight in Oslo");
  const user = await accounts.create();
  const today = ymd(now.year, now.month, now.day);
  const ruleId = randomUUID();
  const { userId, jobId } = await seed(accounts, user);
  const base = { expected_user_id: userId, payroll_revision: PAYROLL_REVISION };
  const running = { start_time: hhmm(now.minutes - 20), end_time: hhmm(now.minutes + 40) };
  await accounts.seed(user, (convex) =>
    convex.mutation(api.recurringShifts.insert, {
      ...base,
      row: {
        id: ruleId,
        job_id: jobId,
        ...running,
        repeat_interval_weeks: 1,
        selected_days: { [String(new Date(`${today}T12:00:00Z`).getUTCDay())]: today },
        end_condition: { type: "end_date", date: today },
        exclusions: [],
      },
    }),
  );
  type Row = { id: string; revision: number; job_id: string; shift_date?: string; start_time: string; end_time: string; exclusions?: string[] };
  const rows = () =>
    accounts.seed(user, async (convex) => ({
      shifts: (await convex.query(api.userShifts.list, { payroll_revision: PAYROLL_REVISION })) as Row[],
      rule: ((await convex.query(api.recurringShifts.list, { payroll_revision: PAYROLL_REVISION })) as Row[]).find((r) => r.id === ruleId)!,
    }));
  /** Moves the pattern's times, as another device would. */
  const move = async (times: { start_time: string; end_time: string }) => {
    const { rule } = await rows();
    const result = await accounts.seed(user, (convex) =>
      convex.mutation(api.recurringShifts.update, { ...base, id: ruleId, expected_revision: rule.revision, set: times }),
    );
    expect(result.status).toBe("ok");
  };

  await accounts.signIn(page, user);
  // While `hold` is set, nothing the server sends reaches the tab, so it still shows the pattern as
  // it was. The tab's own replaceOccurrence call goes out, and everything held then follows it.
  let hold = false;
  await page.routeWebSocket(/\/api\/.*sync/, (ws) => {
    const server = ws.connectToServer();
    const held: (string | Buffer)[] = [];
    ws.onMessage((message) => {
      server.send(message);
      if (hold && String(message).includes("userShifts:replaceOccurrence")) {
        hold = false;
        for (const m of held.splice(0)) ws.send(m);
      }
    });
    server.onMessage((message) => (hold ? held.push(message) : ws.send(message)));
  });
  await page.goto("/");
  const clockOut = page.getByRole("button", { name: "Clock out" });
  await expect(clockOut).toBeEnabled();

  // The shift moved so it ended five minutes ago: nothing is saved and the date stays on the pattern.
  hold = true;
  await move({ start_time: hhmm(now.minutes - 50), end_time: hhmm(now.minutes - 5) });
  await clockOut.click();
  await expect(page.getByRole("region", { name: "Notifications" }).getByText(/This shift was changed or deleted on another device\./)).toBeVisible();
  await expect(clockOut).toBeDisabled();
  const refused = await rows();
  expect(refused.shifts).toEqual([]);
  expect(refused.rule.exclusions).toEqual([]);
  // The tab now has the moved pattern, so Home celebrates the shift that ended.
  await expect(page.getByTestId("celebration-sheet")).toBeVisible();
  await dismissCelebration(page);

  // The shift runs again, then moves to start ten minutes later: the saved shift starts then.
  await move(running);
  await expect(clockOut).toBeEnabled();
  hold = true;
  const moved = hhmm(now.minutes - 10);
  await move({ start_time: moved, end_time: running.end_time });
  await clockOut.click();
  await expect.poll(async () => (await rows()).rule.exclusions).toEqual([today]);
  const { shifts } = await rows();
  expect(shifts).toHaveLength(1);
  expect(shifts[0]).toMatchObject({ job_id: jobId, shift_date: today, start_time: moved });
});

test("clocking in on a job without a wage sets up its pay first, then clocks in", async ({ page, accounts }) => {
  const user = await accounts.create();
  const { userId } = await seed(accounts, user);
  const libraryId = randomUUID();
  await accounts.seed(user, async (convex, id) => {
    await convex.mutation(api.jobs.insert, {
      expected_user_id: id,
      payroll_revision: PAYROLL_REVISION,
      row: { id: libraryId, name: "Night Library", color: "#A855F7", is_default: false, sort_order: 1, currency: "kr" },
    });
  });
  await accounts.signIn(page, user);
  await page.goto("/");

  await page.getByRole("button", { name: "Clock in" }).click();
  const chooser = dialog(page, "Choose a job");
  await settled(chooser);
  await chooser.getByRole("button", { name: /Night Library/ }).click();

  let setup = dialog(page, "Set up your job");
  await settled(setup);
  await expect(setup).toContainText("Night Library");
  await setup.getByRole("button", { name: "Continue" }).click();
  setup = dialog(page, "Choose your wage type");
  await settled(setup);
  await setup.getByTestId("wage.type-rate").click();
  const wage = setup.getByRole("textbox", { name: "Hourly wage" });
  await wage.fill("250");
  await wage.press("Enter");
  await setup.getByRole("button", { name: "Continue" }).click();
  setup = dialog(page, "Supplements");
  await settled(setup);
  await setup.getByRole("button", { name: "Continue" }).click();
  setup = dialog(page, "Almost done");
  await settled(setup);
  await setup.getByRole("button", { name: "Save" }).click();
  await expect(setup).toBeHidden();

  await expect(page.getByText("In progress")).toBeVisible();
  const session = await page.evaluate((key) => localStorage.getItem(key), `dashboard.clock.temporary-session.${userId}`);
  expect(session).toContain(libraryId);
  await expect(page.getByRole("button", { name: "Clock in" })).toBeDisabled();
});
