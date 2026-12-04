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
const friendCard = (page: Page, name: string) => page.getByRole("list", { name: "Friends" }).getByRole("link", { name: new RegExp(name) });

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
  return { day, overnight, recurring };
}

test("A adds B by email, and B sees A with Share back", async ({ page, browser, accounts }) => {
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

test("A opens B's invite link signed out, signs in and shares back", async ({ page, accounts }) => {
  const bea = await accounts.create({ firstName: "Bea" });
  const ada = await accounts.create({ firstName: "Ada" });
  const beaId = await tidexId(accounts, bea);

  await page.goto(`/invite/${beaId}`);
  await expect(page).toHaveURL(/\/sign-in$/);
  await accounts.signIn(page, ada);
  await page.goto("/friends");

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
  await card.click();

  await expect(heading(page, "Bea Testesen")).toBeVisible();
  const schedule = page.getByRole("region", { name: new RegExp(new Date(`${dates.day}T12:00:00Z`).toLocaleString("en-US", { month: "long", timeZone: "UTC" })) });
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
  await expect(notifyMe()).toBeChecked();
  await shot(page, "friends", "profile");

  // Mute and earnings are saved on the server: they survive a reload.
  await toggleRow(page, "Notify me of Bea's shifts").click();
  await expect(notifyMe()).not.toBeChecked();
  await toggleRow(page, "Show Bea my earnings").click();
  await expect(showEarnings()).toBeChecked();
  await page.waitForTimeout(500);
  await page.reload();
  await expect(notifyMe()).not.toBeChecked();
  await expect(showEarnings()).toBeChecked();

  await page.getByRole("button", { name: "Hide Bea from the friends list" }).click();
  await expect(page.getByRole("button", { name: "Show Bea in the friends list" })).toBeVisible();
  // In-app navigation, as a user would: a page load right away could abort the hide in flight.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Friends" }).locator("visible=true").click();
  await expect(page.getByRole("heading", { name: "See when your friends work" })).toBeVisible();
  await openHiddenAndBlocked();
  await page.getByRole("dialog").getByRole("button", { name: "Show, Bea Testesen" }).click();
  await page.keyboard.press("Escape");
  await expect(friendCard(page, "Bea Testesen")).toBeVisible();

  await friendCard(page, "Bea Testesen").click();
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

  await friendCard(page, "Bea Testesen").click();
  await page.getByRole("button", { name: "Stop seeing their shifts" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Stop seeing their shifts" }).click();
  await expect(page).toHaveURL(/\/friends$/);
  await expect(page.getByRole("heading", { name: "See when your friends work" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "See when your friends work" })).toBeVisible();
});
