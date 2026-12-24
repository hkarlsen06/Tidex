import { randomUUID } from "node:crypto";
import type { Browser, Locator, Page } from "@playwright/test";
import type { ConvexHttpClient } from "convex/browser";
import { api, expect, shot, type TestUser, test } from "./fixtures";

const PAYROLL_REVISION = "2026-11";
const ZONE = "Europe/Oslo";

// Shift times are wall-clock values in the owner's zone; the browser runs in the same one,
// so the schedule shows them as recorded.
test.use({ timezoneId: ZONE });

const heading = (page: Page, name: string | RegExp) => page.getByRole("heading", { level: 1, name });
/** A switch's row. On touch screens the row's label is the tap target that covers the switch. */
const toggleRow = (scope: Page | Locator, name: string) => scope.locator("label").filter({ hasText: name });
const friendCard = (page: Page, name: string) => page.getByRole("list", { name: "Friends" }).getByRole("listitem").filter({ hasText: new RegExp(name) });
/**
 * Waits for the profile sheet to finish sliding in. A click before that makes Playwright scroll to
 * reach the row, which the phone drawer reads as a swipe down, and it closes.
 */
const profileSettled = async (page: Page, firstName: string) => {
  const dialog = page.getByRole("dialog", { name: new RegExp(firstName) });
  await expect(dialog).toBeVisible();
  await settled(dialog);
};
/** A card's avatar opens the friend's profile sheet over their calendar; the shift tile opens the calendar alone. */
const openProfile = async (page: Page, name: string) => {
  await friendCard(page, name).getByRole("link", { name: "View profile" }).click();
  await profileSettled(page, name.split(" ")[0]);
};
const openCalendar = (page: Page, name: string) => friendCard(page, name).getByRole("link", { name: /^Shifts for / }).click();
/** On the friend's calendar, the button with their name opens the profile sheet with every setting for the friendship. */
const openSettings = async (page: Page, firstName: string) => {
  await page.getByRole("button", { name: `${firstName}, View profile` }).click();
  await profileSettled(page, firstName);
};

const localDate = (offsetDays: number) => {
  const d = new Date(new Date().toLocaleString("en-US", { timeZone: ZONE }));
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The Tidex user id behind a test account. */
const tidexId = (accounts: Accounts, user: TestUser) => accounts.seed(user, async (_c, id) => id);
type Accounts = Parameters<Parameters<typeof test>[2]>[0]["accounts"];

/** Signs a second browser in as `user`, at the phone or desktop size of the running project. */
async function secondPage(browser: Browser, page: Page, accounts: Accounts, user: TestUser) {
  const context = await browser.newContext({ viewport: page.viewportSize(), locale: "en-US", timezoneId: ZONE, colorScheme: "light" });
  const other = await context.newPage();
  await accounts.signIn(other, user);
  return other;
}

/** One job with a wage, a shift tomorrow, an overnight shift and a one-off recurring occurrence. */
async function seedSchedule(convex: ConvexHttpClient, userId: string) {
  const base = { expected_user_id: userId, payroll_revision: PAYROLL_REVISION };
  await convex.mutation(api.scheduleTimeZone.setMine, { time_zone: ZONE, expected_user_id: userId });
  const jobId = randomUUID();
  await convex.mutation(api.jobs.insert, { ...base, row: { id: jobId, name: "Harbor Café", color: "#3B82F6", is_default: true, sort_order: 0, currency: "kr" } });
  await convex.mutation(api.wageSnapshots.insert, {
    ...base,
    row: { id: randomUUID(), job_id: jobId, hourly_wage: 200, supplements: { rules: [] }, overtime: { enabled: false, weeklyThresholdHours: 40, rules: [] }, tax_enabled: false },
  });
  const day = localDate(1);
  const sameMonth = (date: string) => date.slice(0, 7) === day.slice(0, 7);
  const overnight = sameMonth(addDays(day, 2)) ? addDays(day, 2) : addDays(day, -2);
  const recurring = sameMonth(addDays(day, 7)) ? addDays(day, 7) : addDays(day, -7);
  for (const [date, start, end] of [
    [day, "09:00", "17:00"],
    [overnight, "22:00", "06:00"],
  ]) {
    await convex.mutation(api.userShifts.insert, { ...base, row: { id: randomUUID(), job_id: jobId, shift_date: date, start_time: start, end_time: end } });
  }
  const weekday = String(new Date(`${recurring}T12:00:00Z`).getUTCDay());
  await convex.mutation(api.recurringShifts.insert, {
    ...base,
    row: {
      id: randomUUID(),
      job_id: jobId,
      start_time: "06:30",
      end_time: "10:15",
      repeat_interval_weeks: 0,
      selected_days: { [weekday]: recurring },
      end_condition: { type: "end_date", date: recurring },
      exclusions: [],
    },
  });
  return { day, overnight, recurring, jobId };
}

test("A adds B by email, and B sees A with Share back", { tag: "@clerk" }, async ({ page, browser, accounts }) => {
  const ada = await accounts.create({ firstName: "Ada" });
  const bea = await accounts.create({ firstName: "Bea" });
  await accounts.signIn(page, ada);
  await page.goto("/friends");
  await expect(heading(page, "Friends")).toBeVisible();
  await expect(page.getByRole("heading", { name: "See when your friends work" })).toBeVisible();
  await shot(page, "friends", "list-empty");

  await page.getByRole("button", { name: "Add friend" }).click();
  await page.getByRole("menuitem", { name: "Add with email or username" }).click();
  const sheet = page.getByRole("dialog", { name: "Add friend" });
  await sheet.getByRole("textbox", { name: "Email or username" }).fill("nobody-here@example.com");
  await sheet.getByRole("button", { name: "Add", exact: true }).click();
  await expect(sheet.getByText("No one on Tidex has that email or username.")).toBeVisible();

  await sheet.getByRole("textbox", { name: "Email or username" }).fill(bea.email);
  await expect(sheet.getByText("They see your shifts right away")).toBeVisible();
  await shot(page, "friends", "add-friend");
  await sheet.getByRole("button", { name: "Add", exact: true }).click();
  await expect(sheet.getByText("You now share your shifts with Bea Testesen")).toBeVisible();
  await shot(page, "friends", "add-friend-done");
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(friendCard(page, "Bea Testesen")).toContainText("Not sharing shifts yet");

  const beaPage = await secondPage(browser, page, accounts, bea);
  await beaPage.goto("/friends");
  await expect(friendCard(beaPage, "Ada Testesen")).toBeVisible();
  await expect(beaPage.getByText("Ada can't see your shifts")).toBeVisible();
  await beaPage.getByRole("button", { name: "Share back, Ada Testesen" }).click();
  await expect(beaPage.getByText("Ada can't see your shifts")).toBeHidden();
  // Ada now sees Bea share back, live.
  await expect(friendCard(page, "Bea Testesen")).not.toContainText("Not sharing shifts yet");
  await beaPage.context().close();
});

test("A opens B's invite link signed out, signs in and shares back", { tag: "@clerk" }, async ({ page, accounts }) => {
  const bea = await accounts.create({ firstName: "Bea" });
  const ada = await accounts.create({ firstName: "Ada" });
  const beaId = await tidexId(accounts, bea);

  await page.goto(`/invite/${beaId}`);
  await expect(page).toHaveURL(/\/sign-in$/);
  await accounts.signIn(page, ada);
  // The invitation comes up on whichever tab is open, not only on Friends.
  await page.goto("/schedule");

  const invite = page.getByRole("dialog", { name: "Invitation" });
  await expect(invite.getByRole("heading", { name: "Share your shifts with Bea Testesen?" })).toBeVisible();
  await expect(invite.getByText("They will see the date, start and end of each of your shifts.")).toBeVisible();
  await expect(invite.getByText("Your earnings stay hidden.")).toBeVisible();
  await shot(page, "friends", "invite");
  await toggleRow(invite, "Show earnings").click();
  await expect(invite.getByRole("switch", { name: "Show earnings" })).toBeChecked();
  await expect(invite.getByText("They will also see what you earn.")).toBeVisible();
  await invite.getByRole("button", { name: "Share my shifts" }).click();
  await expect(invite.getByText("You now share your shifts with Bea Testesen")).toBeVisible();
  await shot(page, "friends", "invite-shared");
  await invite.getByRole("button", { name: "Done" }).click();
  await expect(invite).toBeHidden();
  await page.goto("/friends");

  await expect(friendCard(page, "Bea Testesen")).toContainText("Not sharing shifts yet");
  const share = await accounts.seed(ada, async (convex) => {
    const bootstrap = await convex.query(api.sharing.friendsBootstrap, { payroll_revision: PAYROLL_REVISION });
    return bootstrap.friends.find((f: { id: string }) => f.id === beaId)?.iShareWith;
  });
  expect(share).toMatchObject({ showEarningsToThem: true });

  // The invite is spent: a reload does not ask again.
  await page.reload();
  await expect(heading(page, "Friends")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Invitation" })).toBeHidden();

  // Opening it again while sharing says so.
  await page.goto(`/invite/${beaId}`);
  await expect(page.getByRole("dialog", { name: "Invitation" }).getByText("You already share your shifts with Bea Testesen.")).toBeVisible();
});

test("A views B's shared month, with earnings hidden until B shares them", async ({ page, accounts }) => {
  const ada = await accounts.create({ firstName: "Ada" });
  const bea = await accounts.create({ firstName: "Bea" });
  const adaId = await tidexId(accounts, ada);
  const beaId = await tidexId(accounts, bea);
  const dates = await accounts.seed(bea, async (convex, id) => {
    const seeded = await seedSchedule(convex, id);
    await convex.mutation(api.sharing.shareBack, { recipient_id: adaId, show_earnings: false });
    return seeded;
  });

  await accounts.signIn(page, ada);
  await page.goto("/friends");
  const card = friendCard(page, "Bea Testesen");
  await expect(card).toContainText("09:00");
  await expect(card).toContainText("17:00");
  await shot(page, "friends", "list");
  await openCalendar(page, "Bea Testesen");

  await expect(heading(page, "Bea Testesen")).toBeVisible();
  const schedule = page.getByRole("region", { name: new RegExp(new Date(`${dates.day}T12:00:00Z`).toLocaleString("en-US", { month: "long", timeZone: "UTC" })) });
  // The calendar is the default, as on iOS; the list is one tap away.
  await schedule.getByRole("button", { name: "Show list" }).click();
  await expect(schedule.getByText("09:00–17:00")).toBeVisible();
  await expect(schedule.getByText("22:00–06:00")).toBeVisible();
  await expect(schedule.getByText("06:30–10:15")).toBeVisible();
  // Bea keeps earnings to herself: placeholders, never amounts.
  await expect(schedule.getByText("--- kr").first()).toBeVisible();
  await shot(page, "friends", "schedule");

  await accounts.seed(bea, (convex) => convex.mutation(api.sharing.updateMyShare, { viewer_id: adaId, show_earnings: true }));
  await expect(schedule.getByText("--- kr")).toHaveCount(0);
  await expect(schedule.getByText("09:00–17:00")).toBeVisible();
  // Priced by the shared engine at Bea's 200 kr an hour: two 8 h shifts less the default
  // 30 min break (1,500 kr each) and the 3 h 45 min occurrence (750 kr).
  await expect
    .poll(async () => {
      const names = await schedule.getByRole("region", { name: /^Week \d+, total / }).evaluateAll((regions) => regions.map((r) => r.getAttribute("aria-label") ?? ""));
      return names.reduce((sum, name) => sum + Number(name.replace(/^.*total /, "").replace(/[^\d.]/g, "")), 0);
    })
    .toBe(3750);
  await shot(page, "friends", "schedule-earnings");

  await page.getByRole("button", { name: "Next month" }).click();
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(schedule.getByText("09:00–17:00")).toBeVisible();
  expect(beaId).toBeTruthy();
});

test("mute, hide, remove, block and unblock a friend", async ({ page, accounts }) => {
  const ada = await accounts.create({ firstName: "Ada" });
  const bea = await accounts.create({ firstName: "Bea" });
  const adaId = await tidexId(accounts, ada);
  const beaId = await accounts.seed(bea, async (convex, id) => {
    await convex.mutation(api.sharing.shareBack, { recipient_id: adaId, show_earnings: false });
    return id;
  });
  await accounts.seed(ada, (convex) => convex.mutation(api.sharing.shareBack, { recipient_id: beaId, show_earnings: false }));
  const notifyMe = () => page.getByRole("switch", { name: "Notify me of Bea's shifts" });
  const showEarnings = () => page.getByRole("switch", { name: "Show Bea my earnings" });
  const openHiddenAndBlocked = async () => {
    await page.getByRole("button", { name: "Add friend" }).click();
    await page.getByRole("menuitem", { name: "Add with email or username" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Hidden and blocked" }).click();
    // The bottom sheet resizes to the new page; wait until it has settled on screen.
    await expect(page.getByRole("dialog").getByRole("button", { name: /^(Show|Unblock), / }).first()).toBeInViewport({ ratio: 1 });
  };

  await accounts.signIn(page, ada);
  await page.goto(`/friends/${beaId}`);
  await expect(heading(page, "Bea Testesen")).toBeVisible();
  await openSettings(page, "Bea");
  await expect(notifyMe()).toBeChecked();
  await shot(page, "friends", "profile");

  // Mute and earnings are saved on the server: they survive a reload.
  await toggleRow(page, "Notify me of Bea's shifts").click();
  await expect(notifyMe()).not.toBeChecked();
  await toggleRow(page, "Show Bea my earnings").click();
  await expect(showEarnings()).toBeChecked();
  await expect
    .poll(async () => {
      const { friends } = (await accounts.seed(ada, (convex) => convex.query(api.sharing.friendsBootstrap, {}))) as {
        friends: { id: string; sharesWithMe: { notificationFrequency: string } | null; iShareWith: { showEarningsToThem: boolean } | null }[];
      };
      const bea = friends.find((f) => f.id === beaId);
      return [bea?.sharesWithMe?.notificationFrequency, bea?.iShareWith?.showEarningsToThem];
    })
    .toEqual(["muted", true]);
  await page.reload();
  await openSettings(page, "Bea");
  await expect(notifyMe()).not.toBeChecked();
  await expect(showEarnings()).toBeChecked();

  await page.getByRole("button", { name: "Hide Bea from the friends list" }).click();
  await expect(page.getByRole("button", { name: "Show Bea in the friends list" })).toBeVisible();
  await page.keyboard.press("Escape");
  // In-app navigation, as a user would: a page load right away could abort the hide in flight.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Friends" }).locator("visible=true").click();
  await expect(page.getByRole("heading", { name: "See when your friends work" })).toBeVisible();
  await openHiddenAndBlocked();
  await page.getByRole("dialog").getByRole("button", { name: "Show, Bea Testesen" }).click();
  await page.keyboard.press("Escape");
  await expect(friendCard(page, "Bea Testesen")).toBeVisible();

  await openProfile(page, "Bea Testesen");
  await page.getByRole("button", { name: "Stop sharing my shifts" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Stop sharing my shifts" }).click();
  // Bea still shares with Ada, so Ada is offered to share back.
  await expect(page.getByRole("button", { name: "Share back", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Stop sharing my shifts" })).toBeHidden();

  await page.getByRole("button", { name: "Block user" }).click();
  await expect(page.getByRole("alertdialog", { name: "Block Bea Testesen?" })).toBeVisible();
  await page.getByRole("alertdialog").getByRole("button", { name: "Block user" }).click();
  await expect(page).toHaveURL(/\/friends$/);
  await expect(page.getByRole("heading", { name: "See when your friends work" })).toBeVisible();

  await openHiddenAndBlocked();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Blocked users" })).toBeVisible();
  await shot(page, "friends", "hidden-and-blocked");
  await page.getByRole("dialog").getByRole("button", { name: "Unblock, Bea Testesen" }).click();
  await page.keyboard.press("Escape");
  await expect(friendCard(page, "Bea Testesen")).toBeVisible();

  await openProfile(page, "Bea Testesen");
  await page.getByRole("button", { name: "Stop seeing their shifts" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Stop seeing their shifts" }).click();
  await expect(page).toHaveURL(/\/friends$/);
  await expect(page.getByRole("heading", { name: "See when your friends work" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "See when your friends work" })).toBeVisible();
});


/**
 * Waits for a sheet's slide-in to finish, so a click inside it can't land on the backdrop. The
 * phone drawer keeps scrubbed `--drawer-*` animations running while it is open; those never end.
 */
const settled = (dialog: Locator) =>
  dialog.evaluate((el) =>
    Promise.allSettled(
      el
        .getAnimations({ subtree: true })
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity && !(a.effect as KeyframeEffect).getKeyframes().some((k) => Object.keys(k).some((key) => key.startsWith("--drawer"))))
        .map((a) => a.finished),
    ),
  );

const cell = (page: Page, date: string) => page.locator(`[data-date="${date}"]`);
const money = (amount: number) => new RegExp(`${String(amount).replace(/(\d)(?=(\d{3})$)/, "$1[,\\s\u00a0\u202f]?")}`);

/** A date in the same month as `like`, away from every date in `taken`. */
function freeDate(like: string, taken: string[]) {
  for (const offset of [3, 4, 5, 6, -3, -4, -5, -6, 9, -9]) {
    const date = addDays(like, offset);
    if (date.slice(0, 7) === like.slice(0, 7) && !taken.includes(date)) return date;
  }
  throw new Error("no free date");
}

test("A's calendar of B: day totals, multi-day selection, details, and A's own shifts laid over", async ({ page, accounts }) => {
  const ada = await accounts.create({ firstName: "Ada" });
  const bea = await accounts.create({ firstName: "Bea" });
  const adaId = await tidexId(accounts, ada);
  const dates = await accounts.seed(bea, async (convex, id) => {
    const seeded = await seedSchedule(convex, id);
    await convex.mutation(api.sharing.shareBack, { recipient_id: adaId, show_earnings: true });
    return seeded;
  });
  // Ada works part of Bea's day, and a day of her own; Bea's other days are only hers.
  const own = freeDate(dates.day, [dates.day, dates.overnight, dates.recurring]);
  await accounts.seed(ada, async (convex, id) => {
    const base = { expected_user_id: id, payroll_revision: PAYROLL_REVISION };
    const jobId = randomUUID();
    await convex.mutation(api.jobs.insert, { ...base, row: { id: jobId, name: "Library", color: "#10B981", is_default: true, sort_order: 0, currency: "kr" } });
    await convex.mutation(api.wageSnapshots.insert, {
      ...base,
      row: { id: randomUUID(), job_id: jobId, hourly_wage: 150, supplements: { rules: [] }, overtime: { enabled: false, weeklyThresholdHours: 40, rules: [] }, tax_enabled: false },
    });
    for (const date of [dates.day, own]) {
      await convex.mutation(api.userShifts.insert, { ...base, row: { id: randomUUID(), job_id: jobId, shift_date: date, start_time: "10:00", end_time: "14:00" } });
    }
  });

  await accounts.signIn(page, ada);
  await page.goto("/friends");
  await openCalendar(page, "Bea Testesen");
  await expect(heading(page, "Bea Testesen")).toBeVisible();
  // The page is the schedule, as on iOS: the friendship's settings wait in the profile sheet.
  await expect(page.getByRole("button", { name: "Bea, View profile" })).toBeVisible();
  await expect(page.getByRole("switch", { name: "Notify me of Bea's shifts" })).toHaveCount(0);

  const calendar = page.getByTestId("friend-calendar");
  await expect(cell(page, dates.day)).toContainText("09:00");
  await expect(cell(page, dates.day)).toContainText("17:00");
  await expect(cell(page, dates.recurring)).toContainText("06:30");
  const total = page.getByTestId("friend-calendar-total");
  await expect(total).toContainText(money(3750));
  await page.getByRole("radio", { name: "Earnings" }).click();
  await expect(cell(page, dates.day)).toContainText("1,500");
  await shot(page, "friends-schedule", "calendar-earnings");

  // Select two days: the header adds them up, a single one offers Details.
  await cell(page, dates.day).click();
  await expect(total).toContainText(money(1500));
  await expect(page.getByTestId("friend-selection-bar").getByRole("button", { name: "Details" })).toBeVisible();
  await cell(page, dates.overnight).click();
  await expect(total).toContainText(money(3000));
  await expect(page.getByTestId("friend-selection-bar")).toContainText("2");
  await shot(page, "friends-schedule", "calendar-selection");
  await page.getByTestId("friend-selection-bar").getByRole("button", { name: "Cancel" }).click();
  await expect(total).toContainText(money(3750));

  // Details opens the shift read-only, with pay.
  await cell(page, dates.day).click();
  await page.getByTestId("friend-selection-bar").getByRole("button", { name: "Details" }).click();
  const sheet = page.getByRole("dialog", { name: "Shift Details" });
  await settled(sheet);
  await expect(sheet.getByText("09:00–17:00")).toBeVisible();
  await expect(sheet.getByTestId("friend-shift-header")).toContainText("Gross Pay");
  await expect(sheet.getByTestId("shift-earnings.total")).toContainText("= Gross Pay");
  await expect(sheet.getByText(money(1500)).first()).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Edit" })).toHaveCount(0);
  await shot(page, "friends-schedule", "shift-details");
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(sheet).toBeHidden();

  // Superimposing: the legend explains the marks, and a tap opens the shift instead of selecting.
  await page.getByRole("button", { name: "Show my shifts" }).click();
  await expect(page.getByTestId("superimpose-legend")).toContainText("Both working");
  await expect(page.getByTestId("superimpose-legend")).toContainText("Only Bea");
  await expect(cell(page, dates.day).locator('[data-marker="both"]')).toBeVisible();
  await expect(cell(page, dates.recurring).locator('[data-marker="friend"]')).toBeVisible();
  await expect(cell(page, dates.overnight).locator('[data-marker="friend"]')).toBeVisible();
  await expect(cell(page, own).locator('[data-marker="you"]')).toBeVisible();
  // Ada's own pay (4 h at 150 kr) fills her cells, also where Bea works.
  await expect(cell(page, own)).toContainText("600");
  await expect(cell(page, dates.day)).toContainText("600");
  // Bea's times stay hidden on the days only she works.
  await expect(cell(page, dates.recurring)).not.toContainText("750");
  await shot(page, "friends-schedule", "superimpose");
  await cell(page, dates.recurring).click();
  const second = page.getByRole("dialog", { name: "Shift Details" });
  await settled(second);
  await expect(second.getByText("06:30–10:15")).toBeVisible();
  await second.getByRole("button", { name: "Done" }).click();
  await expect(second).toBeHidden();
  await page.getByRole("button", { name: "Hide my shifts" }).click();
  await expect(page.getByTestId("superimpose-legend")).toHaveCount(0);
  await expect(calendar).toBeVisible();
});

test("A taps B's shift without earnings: details show times and no pay", async ({ page, accounts }) => {
  const ada = await accounts.create({ firstName: "Ada" });
  const bea = await accounts.create({ firstName: "Bea" });
  const adaId = await tidexId(accounts, ada);
  const dates = await accounts.seed(bea, async (convex, id) => {
    const seeded = await seedSchedule(convex, id);
    const twoShifts = freeDate(seeded.day, [seeded.day, seeded.overnight, seeded.recurring]);
    for (const [start, end] of [
      ["14:00", "22:00"],
      ["06:00", "10:00"],
    ]) {
      await convex.mutation(api.userShifts.insert, {
        expected_user_id: id,
        payroll_revision: PAYROLL_REVISION,
        row: { id: randomUUID(), job_id: seeded.jobId, shift_date: twoShifts, start_time: start, end_time: end },
      });
    }
    await convex.mutation(api.sharing.shareBack, { recipient_id: adaId, show_earnings: false });
    return { ...seeded, twoShifts };
  });

  await accounts.signIn(page, ada);
  await page.goto("/friends");
  await openCalendar(page, "Bea Testesen");
  await expect(cell(page, dates.day)).toContainText("09:00");
  // Nothing to add up without earnings: no total, no selection bar, the tap opens the shift.
  await expect(page.getByTestId("friend-calendar-total")).toHaveCount(0);
  await shot(page, "friends-schedule", "calendar-no-earnings");
  await cell(page, dates.day).click();
  await expect(page.getByTestId("friend-selection-bar")).toHaveCount(0);
  const sheet = page.getByRole("dialog", { name: "Shift Details" });
  await settled(sheet);
  await expect(sheet.getByText("09:00–17:00")).toBeVisible();
  await expect(sheet.getByText(/Net Pay|Gross Pay/)).toHaveCount(0);
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(sheet).toBeHidden();

  // A day with two shifts lists both, earliest first, and a row opens that shift.
  await cell(page, dates.twoShifts).click();
  const day = page.getByRole("dialog").filter({ has: page.getByTestId("friend-day-sheet") });
  await expect(day).toBeVisible();
  await settled(day);
  const rows = day.getByRole("button", { name: /\d{2}:\d{2}–\d{2}:\d{2}/ });
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("06:00–10:00");
  await expect(rows.nth(1)).toContainText("14:00–22:00");
  await shot(page, "friends-schedule", "day-shifts");
  await rows.nth(1).click();
  await expect(day).toBeHidden();
  const late = page.getByRole("dialog", { name: "Shift Details" });
  await settled(late);
  await expect(late.getByText("14:00–22:00")).toBeVisible();
  await late.getByRole("button", { name: "Done" }).click();
  await expect(late).toBeHidden();

  // The list rows open it too.
  await page.getByRole("button", { name: "Show list" }).click();
  await page.getByRole("button", { name: /09:00–17:00/ }).click();
  const fromList = page.getByRole("dialog", { name: "Shift Details" });
  await settled(fromList);
  await expect(fromList.getByText("09:00–17:00")).toBeVisible();
});

test("without a job, only Home lists friends' next shifts, and a tap opens the calendar without the message", async ({ page, accounts }) => {
  const ada = await accounts.create({ firstName: "Ada" });
  const bea = await accounts.create({ firstName: "Bea" });
  const adaId = await tidexId(accounts, ada);
  await accounts.seed(bea, async (convex, id) => {
    await seedSchedule(convex, id);
    await convex.mutation(api.sharing.shareBack, { recipient_id: adaId, show_earnings: false });
    const thread = (await convex.mutation(api.threads.getOrCreateDirect, { other_user_id: adaId })) as { thread_id: string };
    await convex.mutation(api.messages.send, { thread_id: thread.thread_id, client_id: randomUUID(), body: "See you at the harbor" });
  });

  await accounts.signIn(page, ada);
  await page.goto("/friends");
  await expect(friendCard(page, "Bea Testesen").getByText("See you at the harbor")).toBeVisible();
  await page.goto("/");
  const next = page.getByRole("heading", { name: "Friends' next shifts" });
  await expect(next).toBeVisible();
  const card = page.getByRole("listitem").filter({ hasText: "Bea Testesen" });
  await expect(card).toContainText("09:00");
  await expect(card.getByText("See you at the harbor")).toHaveCount(0);

  await card.getByRole("button", { name: "Bea Testesen", exact: true }).click();
  // The calendar alone, not the profile sheet over it.
  await expect(page).toHaveURL(/\/friends\/[^/?]+$/);
  await expect(heading(page, "Bea Testesen")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  for (const path of ["/stats", "/schedule", "/add"]) {
    await page.goto(path);
    await expect(page.getByRole("button", { name: "Add a job" }).first()).toBeVisible();
    await expect(next).toHaveCount(0);
  }
});

test("a shared-shift push opens the friend's calendar on the new shift's month, lit", async ({ page, accounts }) => {
  const ada = await accounts.create({ firstName: "Ada" });
  const bea = await accounts.create({ firstName: "Bea" });
  const adaId = await tidexId(accounts, ada);
  const beaId = await tidexId(accounts, bea);
  // Two months ahead, outside the month the calendar would open on.
  const date = addDays(localDate(0), 60);
  await accounts.seed(bea, async (convex, id) => {
    const base = { expected_user_id: id, payroll_revision: PAYROLL_REVISION };
    await convex.mutation(api.scheduleTimeZone.setMine, { time_zone: ZONE, expected_user_id: id });
    const jobId = randomUUID();
    await convex.mutation(api.jobs.insert, { ...base, row: { id: jobId, name: "Harbor Café", is_default: true, sort_order: 0, currency: "kr" } });
    await convex.mutation(api.userShifts.insert, { ...base, row: { id: randomUUID(), job_id: jobId, shift_date: date, start_time: "09:00", end_time: "17:00" } });
    await convex.mutation(api.sharing.shareBack, { recipient_id: adaId, show_earnings: false });
  });

  await accounts.signIn(page, ada);
  // A slow connection: the friend's months arrive four seconds after the calendar asks, later than the highlight lasts.
  let slow = false;
  await page.routeWebSocket(/\/api\/.*sync/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((message) => {
      if (String(message).includes("sharing:sharedMonth")) slow = true;
      server.send(message);
    });
    // Once slow, every message waits the same time, so none overtakes another.
    server.onMessage((message) => (slow ? setTimeout(() => ws.send(message), 4000) : ws.send(message)));
  });
  await page.goto(`/friends/${beaId}?dates=${date}`);
  const cell = page.locator(`[data-date="${date}"]`);
  await expect(cell).toHaveAccessibleName(/09:00 to 17:00/);
  await expect(cell).toHaveAttribute("data-new", "true");
  // Only for a moment, as on iOS.
  await expect(cell).not.toHaveAttribute("data-new", "true", { timeout: 8000 });
});

test("sharing an invite offers notifications from a tap of its own, since the share sheet used up the click", async ({ page, accounts }, info) => {
  test.skip(info.project.name !== "desktop", "The toast doesn't depend on the viewport, and each run creates a Clerk user.");
  const user = await accounts.create();
  await page.addInitScript(() => {
    const w = window as { e2eShared?: string[]; e2eAsked?: boolean[] };
    w.e2eShared = [];
    w.e2eAsked = [];
    navigator.share = async (data) => void w.e2eShared!.push(data?.text ?? "");
    navigator.canShare = () => true;
    // Nobody has answered yet. The prompt records whether the tap that asked could still show it.
    Object.defineProperty(Notification, "permission", { get: () => "default", configurable: true });
    PushManager.prototype.getSubscription = async () => null;
    PushManager.prototype.subscribe = async () => {
      w.e2eAsked!.push(navigator.userActivation.isActive);
      throw new DOMException("Dismissed", "NotAllowedError");
    };
  });
  await accounts.signIn(page, user);
  await page.goto("/friends");
  await page.getByRole("button", { name: "Invite a friend" }).click();
  await expect.poll(() => page.evaluate(() => (window as { e2eShared?: string[] }).e2eShared)).toEqual([expect.stringContaining("/invite/")]);

  const toasts = page.getByRole("region", { name: "Notifications" });
  await expect(toasts.getByText("Get notified when your friend shares their shifts")).toBeVisible();
  await shot(page, "friends", "invite-notify");
  await toasts.getByRole("button", { name: "Enable" }).click();
  await expect.poll(() => page.evaluate(() => (window as { e2eAsked?: boolean[] }).e2eAsked)).toEqual([true]);
});

test("Back from a friend's chat or calendar returns to the list where it was", async ({ page, accounts }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 1024, "the list stays beside the friend from 1024 px");
  const ada = await accounts.create({ firstName: "Ada" });
  const friends = await Promise.all(Array.from({ length: 12 }, (_, i) => accounts.create({ firstName: `Venn${String.fromCharCode(65 + i)}` })));
  await accounts.seed(ada, (convexA, adaId) =>
    Promise.all(
      friends.map((friend) =>
        accounts.seed(friend, async (convex, friendId) => {
          await convex.mutation(api.sharing.shareBack, { recipient_id: adaId, show_earnings: false });
          await convexA.mutation(api.sharing.shareBack, { recipient_id: friendId, show_earnings: false });
        }),
      ),
    ),
  );
  await accounts.signIn(page, ada);
  await page.goto("/friends");
  await expect(page.getByRole("list", { name: "Friends" }).getByRole("listitem")).toHaveCount(12);
  const last = friendCard(page, "VennL");
  await last.scrollIntoViewIfNeeded();
  const scrolled = await page.evaluate(() => scrollY);
  expect(scrolled).toBeGreaterThan(100);

  await last.getByRole("button", { name: /VennL/ }).click();
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  await page.getByRole("link", { name: "Back" }).click();
  await expect(last).toBeVisible();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(scrolled);

  // The avatar opens the profile over the friend's calendar, which has its own Back below the sidebar's width.
  if (page.viewportSize()!.width >= 768) return;
  await openProfile(page, "VennL");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("main").getByRole("link", { name: "Friends" }).click();
  await expect(last).toBeVisible();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(scrolled);
});
