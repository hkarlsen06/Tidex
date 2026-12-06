import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";
import { type Accounts, api, makeAdmin, shot, type TestUser, test } from "./fixtures";

/**
 * axe-core on every main screen, sheet and dialog, in light and dark, at each project's width.
 * A serious or critical WCAG 2.2 A or AA violation fails the test. With E2E_SHOTS=1 every scanned
 * state is also saved to e2e/screenshots/a11y/.
 */

const ZONE = "Europe/Oslo";
const PAYROLL = "2026-11";
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const THEMES = ["light", "dark"] as const;

// Without motion, a scan never lands mid-transition, where colours are between two states.
test.use({ timezoneId: ZONE, contextOptions: { reducedMotion: "reduce" } });

const today = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(new Date());
const heading = (page: Page, name: string | RegExp) => page.getByRole("heading", { level: 1, name });

/**
 * Violations left open on purpose, each matched by rule and by the element or an ancestor. Delete
 * an entry with the change that fixes it.
 */
const KNOWN: { rule: string; within: string; why: string }[] = [
  {
    rule: "label-content-name-mismatch",
    within: '[data-testid="shift-row"], [data-testid="event-row"]',
    why: 'The name spells out what the card abbreviates ("Sun · 6 Dec" is read "Sunday, December 6") and adds the pay basis.',
  },
  {
    rule: "target-size",
    within: "[data-month]",
    why: "Stats year bars are 22 px wide at 360 px; the month pager above picks the same months (the 2.5.8 equivalent exception).",
  },
  // CalendarGrid, FriendCalendar and MonthPager are being redrawn as iOS tiles by another change.
  { rule: "label-content-name-mismatch", within: "button[data-date]", why: "Calendar cell names leave out the week number and amounts the cell shows." },
  { rule: "color-contrast", within: "button[data-date]", why: "Week numbers and other months' days are under 4.5:1." },
  { rule: "label-content-name-mismatch", within: "button[aria-haspopup=dialog].touch-pan-y", why: "The month pager's name is the month alone; it also shows the total." },
];

type Finding = { state: string; theme: string; rule: string; impact: string; help: string; nodes: string[] };

/** Collects each state's violations and fails the test once, listing all of them. */
function scanner(page: Page) {
  const findings: Finding[] = [];
  return {
    async scan(state: string) {
      for (const theme of THEMES) {
        await page.emulateMedia({ colorScheme: theme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        // A paused or looping animation never finishes, so the wait gives up after two seconds.
        await page.evaluate(() =>
          Promise.race([
            Promise.all([document.fonts.ready, ...document.getAnimations().filter((a) => a.timeline === document.timeline && a.playState === "running" && a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished)]),
            new Promise((resolve) => setTimeout(resolve, 2000)),
          ]),
        );
        await shot(page, "a11y", `${state}-${theme}`);
        const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        for (const v of violations) {
          if (v.impact !== "serious" && v.impact !== "critical") continue;
          const known = KNOWN.filter((k) => k.rule === v.id).map((k) => k.within);
          const open = [];
          for (const n of v.nodes) {
            const selector = String(n.target.at(-1));
            const isKnown = known.length > 0 && (await page.evaluate(([selector, within]) => !!document.querySelector(selector)?.closest(within), [selector, known.join(", ")] as const));
            if (!isKnown) open.push(`${n.html.slice(0, 160)}\n    ${n.failureSummary?.split("\n").slice(1, 2).join("") ?? ""}`);
          }
          if (open.length > 0) findings.push({ state, theme, rule: v.id, impact: v.impact, help: v.help, nodes: open });
        }
      }
    },
    done() {
      const report = findings.map((f) => `${f.state} (${f.theme}) ${f.rule}: ${f.help}\n  ${f.nodes.join("\n  ")}`).join("\n");
      expect(findings.length, report).toBe(0);
    },
  };
}

/** Waits until a sheet or dialog has stopped moving. */
async function settled(locator: Locator) {
  await expect(locator).toBeVisible();
  await locator.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).filter((a) => a.timeline === document.timeline).map((a) => a.finished)));
}

async function seedPay(accounts: Accounts, user: TestUser) {
  return accounts.seed(user, async (convex, userId) => {
    const base = { expected_user_id: userId, payroll_revision: PAYROLL };
    await convex.mutation(api.scheduleTimeZone.setMine, { time_zone: ZONE, expected_user_id: userId });
    const job = randomUUID();
    await convex.mutation(api.jobs.insert, { ...base, row: { id: job, name: "Harbor Cafe", color: "#3B82F6", is_default: true, sort_order: 0, currency: "kr" } });
    await convex.mutation(api.wageSnapshots.insert, {
      ...base,
      row: { id: randomUUID(), job_id: job, hourly_wage: 200, supplements: { rules: [] }, overtime: { enabled: false, weeklyThresholdHours: 40, rules: [] }, tax_enabled: true, tax_percentage: 30, break_enabled: false },
    });
    const first = `${today.slice(0, 7)}-01`;
    for (const [date, start, end] of [
      [first, "08:00", "16:00"],
      [today, "00:00", "23:59"],
    ]) {
      await convex.mutation(api.userShifts.insert, { ...base, row: { id: randomUUID(), job_id: job, shift_date: date, start_time: start, end_time: end, note: "Inventory" } });
    }
    return job;
  });
}

test("signed out: welcome, log in, sign up and reset password", async ({ page }) => {
  const axe = scanner(page);
  await page.goto("/welcome");
  await expect(heading(page, "Know what your shift is worth")).toBeVisible();
  await axe.scan("welcome");
  await page.getByTestId("onboarding.currency").click();
  const picker = page.getByRole("dialog");
  await settled(picker);
  await axe.scan("welcome-currency");
  await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
  await page.getByTestId("onboarding.welcome.continue").click();
  await expect(page.getByTestId("onboarding.demo.skip")).toBeVisible();
  await axe.scan("welcome-demo");

  for (const [path, title] of [
    ["/sign-in", "Log in"],
    ["/sign-up", "Create account"],
    ["/reset-password", /password/i],
  ] as const) {
    await page.goto(path);
    await expect(heading(page, title)).toBeVisible();
    await axe.scan(path.slice(1));
  }
  axe.done();
});

test("terms and onboarding", async ({ page, accounts }) => {
  const axe = scanner(page);
  const fresh = await accounts.create({ terms: false });
  await accounts.signIn(page, fresh);
  await page.goto("/");
  await expect(heading(page, "Terms and Privacy")).toBeVisible();
  await axe.scan("terms");

  const user = await accounts.create({ onboarded: false });
  await page.context().clearCookies();
  await accounts.signIn(page, user);
  await page.goto("/");
  await expect(heading(page, "What do you want first?")).toBeVisible();
  await axe.scan("onboarding-intent");
  await page.getByRole("button", { name: "Calculate my pay" }).click();
  await expect(page.getByRole("textbox", { name: "Job name" })).toBeVisible();
  await axe.scan("onboarding-job");
  await page.getByRole("textbox", { name: "Job name" }).fill("City Library");
  await page.getByTestId("onboarding.jobBasics.continue").click();
  await expect(page.getByTestId("onboarding.wage.continue")).toBeVisible();
  await axe.scan("onboarding-wage");
  axe.done();
});

test("home, schedule, add and stats", async ({ page, accounts }) => {
  const axe = scanner(page);
  const user = await accounts.create();
  await seedPay(accounts, user);
  await accounts.signIn(page, user);

  await page.goto("/");
  await expect(heading(page, "Home")).toBeVisible();
  await expect(page.getByRole("button", { name: /In progress/ })).toBeVisible();
  await axe.scan("home");

  await page.goto("/schedule");
  await expect(heading(page, "Schedule")).toBeVisible();
  const showCalendar = page.getByRole("button", { name: "Show calendar" });
  await expect(showCalendar.or(page.getByTestId("calendar")).first()).toBeVisible();
  if (await showCalendar.isVisible()) await showCalendar.click();
  await expect(page.locator(`[data-date="${today}"]`)).toHaveAttribute("aria-label", /shift/);
  await axe.scan("schedule-calendar");
  const showList = page.getByRole("button", { name: "Show list" });
  if (await showList.isVisible()) await showList.click();
  await expect(page.getByTestId("schedule-list")).toBeVisible();
  await axe.scan("schedule-list");

  await page.getByTestId("shift-row").first().getByRole("button").first().click();
  const details = page.getByRole("dialog", { name: "Shift Details" });
  await settled(details);
  await axe.scan("shift-details");
  await page.keyboard.press("Escape");
  await expect(details).toBeHidden();

  await page.goto("/add");
  await expect(heading(page, /Add/)).toBeVisible();
  await axe.scan("add");

  await page.goto("/stats");
  await expect(heading(page, "Stats")).toBeVisible();
  await expect(page.getByRole("term").filter({ hasText: "Shifts" })).toBeVisible();
  await axe.scan("stats");
  axe.done();
});

test("friends and chat", async ({ page, accounts }) => {
  const axe = scanner(page);
  const [ada, bea] = await Promise.all([accounts.create({ firstName: "Ada" }), accounts.create({ firstName: "Bea" })]);
  await seedPay(accounts, bea);
  const { beaId, threadId } = await accounts.seed(ada, (convexA, adaId) =>
    accounts.seed(bea, async (convexB, beaId) => {
      await convexB.mutation(api.sharing.shareBack, { recipient_id: adaId, show_earnings: true });
      await convexA.mutation(api.sharing.shareBack, { recipient_id: beaId, show_earnings: false });
      const thread = (await convexA.mutation(api.threads.getOrCreateDirect, { other_user_id: beaId })) as { thread_id: string };
      await convexB.mutation(api.messages.send, { thread_id: thread.thread_id, client_id: randomUUID(), body: "See you at the harbor" });
      await convexA.mutation(api.messages.send, { thread_id: thread.thread_id, client_id: randomUUID(), body: "On my way" });
      return { beaId, threadId: thread.thread_id };
    }),
  );
  await accounts.signIn(page, ada);

  await page.goto("/friends");
  await expect(heading(page, "Friends")).toBeVisible();
  await expect(page.getByRole("list", { name: "Friends" }).getByText(/Bea/).first()).toBeVisible();
  await axe.scan("friends");

  await page.goto(`/friends/${beaId}`);
  await expect(page.getByRole("button", { name: /Bea's shift/ }).first()).toBeVisible();
  await axe.scan("friend-schedule");

  await page.goto("/friends/chat");
  await expect(page.getByText("On my way").first()).toBeVisible();
  await axe.scan("chat-inbox");

  await page.goto(`/friends/chat/${threadId}`);
  await expect(page.getByText("See you at the harbor")).toBeVisible();
  await axe.scan("chat-thread");
  await page.getByRole("button", { name: "Open attachments" }).click();
  await expect(page.getByRole("button", { name: "Shift calendar" })).toBeVisible();
  await axe.scan("chat-attachments");
  axe.done();
});

test("settings and its subpages", async ({ page, accounts }) => {
  const axe = scanner(page);
  const user = await accounts.create();
  const job = await seedPay(accounts, user);
  await accounts.signIn(page, user);

  await page.goto("/settings");
  await expect(heading(page, "Account & Settings")).toBeVisible();
  await axe.scan("settings");
  for (const [path, title] of [
    ["/settings/profile", "Account"],
    ["/settings/security", "Login and security"],
    ["/settings/appearance", "Appearance"],
    ["/settings/notifications", "Notifications"],
    ["/settings/feedback", "Feedback"],
    ["/settings/ai", "Connect your AI"],
    ["/settings/jobs", "Manage jobs"],
    [`/settings/jobs/${job}`, "Jobs & Pay"],
    ["/settings/recurring", "Recurring shifts"],
    ["/settings/calendar-sync", "Calendar sync"],
    ["/settings/calendar-import", "Import from calendar"],
    ["/settings/data", "Shift report"],
  ] as const) {
    await page.goto(path);
    await expect(heading(page, title)).toBeVisible();
    await axe.scan(path.slice(1).replaceAll("/", "-").replace(job, "job"));
  }

  await page.goto("/settings/profile");
  await page.getByRole("button", { name: "Delete Account" }).click();
  const confirm = page.getByRole("dialog");
  await settled(confirm);
  await axe.scan("delete-account");
  axe.done();
});

test("admin", async ({ page, accounts }) => {
  const axe = scanner(page);
  const user = await accounts.create();
  await makeAdmin(accounts, user);
  await accounts.signIn(page, user);
  for (const path of ["", "/users", "/stats", "/feedback", "/reports", "/shares", "/broadcast", "/audit"]) {
    await page.goto(`/settings/admin${path}`);
    await expect(page.getByRole("heading").first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    await axe.scan(`admin${path.replace("/", "-")}`);
  }
  axe.done();
});
