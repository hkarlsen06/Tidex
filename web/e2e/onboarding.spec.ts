import { expect, type Page } from "@playwright/test";
import { api, clerkApi, settleForShot, shot, type TestUser, TEST_CODE, test } from "./fixtures";

type Row = Record<string, unknown> & { id: string; deleted_at?: string | null };
type Accounts = { seed: <T>(user: TestUser, run: (convex: import("convex/browser").ConvexHttpClient, id: string) => Promise<T>) => Promise<T> };

/** The live rows the server holds for the account. */
async function serverRows(accounts: Accounts, user: TestUser) {
  return await accounts.seed(user, async (convex) => {
    const args = { payroll_revision: "2026-11" };
    const [jobs, snapshots, shifts, settings, current] = await Promise.all([
      convex.query(api.jobs.list, args) as Promise<Row[]>,
      convex.query(api.wageSnapshots.list, args) as Promise<Row[]>,
      convex.query(api.userShifts.list, args) as Promise<Row[]>,
      convex.query(api.userSettings.mine, {}) as Promise<Row | null>,
      convex.query(api.users.current, {}) as Promise<{ finished_onboarding: boolean } | null>,
    ]);
    const live = (list: Row[]) => list.filter((r) => r.deleted_at == null);
    return { jobs: live(jobs), snapshots: live(snapshots), shifts: live(shifts), settings, finished: current?.finished_onboarding ?? false };
  });
}

async function clerkIdOf(email: string) {
  const users = await clerkApi<{ id: string }[]>("GET", `/users?email_address=${encodeURIComponent(email)}`);
  return users[0]!.id;
}

const heading = (page: Page, name: string | RegExp) => page.getByRole("heading", { level: 1, name });

/** "1,600" in any grouping the app's locale uses. */
const sixteenHundred = /1[,.\s  ]?600/;

/** Signs up through the form and the emailed code, like auth.spec. */
async function signUp(page: Page, email: string) {
  await page.getByRole("button", { name: "Email" }).click();
  await page.getByRole("textbox", { name: "First name" }).fill("Ada");
  await page.getByRole("textbox", { name: "Last name" }).fill("Testesen");
  await page.getByRole("textbox", { name: "Email" }).fill(email);
  await page.getByRole("textbox", { name: "At least 8 characters" }).fill("tidex-e2e-Passord-42");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(heading(page, "Check your email")).toBeVisible();
  await page.getByRole("textbox", { name: /code/i }).fill(TEST_CODE);
}

/** Welcome, then the demo with 08:00-16:00 picked; returns the pay the demo shows. */
async function buildDemoShift(page: Page) {
  await page.goto("/");
  await expect(page).toHaveURL(/\/welcome$/);
  await expect(heading(page, "Know what your shift is worth")).toBeVisible();
  await expect(page.getByText("Free. No ads, no subscription.")).toBeVisible();
  await shot(page, "onboarding", "welcome");
  await page.getByTestId("onboarding.welcome.continue").click();

  await expect(page).toHaveURL(/step=demo/);
  await expect(page.getByText("Pick the shift's time.")).toBeVisible();
  await expect(page.getByTestId("onboarding.demo.save")).toBeDisabled();
  await shot(page, "onboarding", "demo-empty");
  await page.getByRole("button", { name: "08:00-16:00" }).click();
  const pay = page.getByTestId("onboarding.demo.pay");
  await expect(pay).toBeVisible();
  await expect(page.getByText(/Example at .*\/h/)).toBeVisible();
  await page.waitForTimeout(700);
  // The pay panel is pinned over the page's bottom on a phone; the times above it stay clear of it.
  const end = await page.getByRole("textbox", { name: "End" }).boundingBox();
  const panel = await pay.locator("xpath=ancestor::section").boundingBox();
  expect(end!.y + end!.height).toBeLessThanOrEqual(panel!.y);
  await shot(page, "onboarding", "demo-pay");
}

test("a visitor adds a demo shift, signs up, sets up a job and sees the shift's pay on Home", { tag: "@clerk" }, async ({ page, accounts }) => {
  await buildDemoShift(page);
  await page.getByTestId("onboarding.demo.save").click();

  await expect(page).toHaveURL(/\/sign-up$/);
  await expect(page.getByText("Create an account to save the shift.")).toBeVisible();
  await shot(page, "onboarding", "sign-up-with-demo");
  const email = accounts.email();
  await signUp(page, email);

  // Purpose.
  await expect(heading(page, "What do you want first?")).toBeVisible();
  await expect(page).toHaveURL(/\/onboarding$/);
  await shot(page, "onboarding", "purpose");
  await page.getByRole("button", { name: "Calculate my pay" }).click();

  // Job basics.
  await expect(heading(page, "Name your first job")).toBeVisible();
  await expect(page.getByText("Step 1 of 2")).toBeVisible();
  await expect(page.getByTestId("onboarding.jobBasics.continue")).toBeDisabled();
  await page.getByRole("textbox", { name: "Job name" }).fill("Harbor Café");
  await page.getByRole("radio", { name: "Green", exact: true }).click();
  await shot(page, "onboarding", "job-basics");
  await page.getByTestId("onboarding.jobBasics.continue").click();

  // Wage: an hourly wage in the carried currency, typed.
  await expect(heading(page, "What's your hourly wage?")).toBeVisible();
  await expect(page.getByText("Step 2 of 2")).toBeVisible();
  await page.getByTestId("wage.type-rate").click();
  await page.getByRole("textbox", { name: "Your hourly wage" }).fill("200");
  await page.getByRole("textbox", { name: "Your hourly wage" }).press("Enter");
  await shot(page, "onboarding", "wage");
  await page.getByTestId("onboarding.wage.continue").click();

  // Result: the carried shift, priced by the engine with the wage just saved.
  await expect(heading(page, "What your shift pays")).toBeVisible();
  const gross = page.getByTestId("onboarding.result.gross");
  await expect(gross).toContainText(sixteenHundred);
  await expect(page.getByTestId("onboarding.result.assumptions")).toContainText("Tidex assumes no unpaid break, no tax withheld, and payday on the 15th of each month.");
  await page.waitForTimeout(700);
  await shot(page, "onboarding", "result-carried");
  const grossText = (await gross.innerText()).replace(/^.*?(\$\s?[\d,.\s ]+)$/s, "$1");
  await page.getByTestId("onboarding.result.save-shift").click();

  // The shift lands on Home, or on Schedule when it has already ended, with the same figure.
  await expect(page).toHaveURL(/\/($|schedule)/);
  await expect(page.getByText(sixteenHundred).first()).toBeVisible();
  expect(grossText).toMatch(sixteenHundred);
  await shot(page, "onboarding", "after-save");

  // The setup went through the same writes as the app: one job, one baseline wage, the settings and the shift.
  const user = { id: await clerkIdOf(email), email, password: "tidex-e2e-Passord-42", firstName: "Ada" };
  const rows = await serverRows(accounts, user);
  expect(rows.finished).toBe(true);
  expect(rows.jobs.map((j) => [j.name, j.color, j.currency, j.is_default])).toEqual([["Harbor Café", "#22C55E", "$", true]]);
  expect(rows.snapshots.map((s) => [s.from_date ?? null, s.hourly_wage, s.wage_level ?? null, s.break_enabled, s.tax_enabled])).toEqual([[null, 200, null, false, false]]);
  expect(rows.shifts.map((s) => [s.job_id, s.start_time, s.end_time])).toEqual([[rows.jobs[0]!.id, "08:00", "16:00"]]);
  expect(rows.settings?.currency).toBe("$");
});

test("skipping the demo carries nothing into sign-up, and Log in is reachable from Welcome", async ({ page }) => {
  await page.goto("/welcome");
  await expect(heading(page, "Know what your shift is worth")).toBeVisible();
  await page.getByTestId("onboarding.welcome.continue").click();
  await expect(page.getByTestId("onboarding.demo.skip")).toBeVisible();
  await page.getByTestId("onboarding.demo.skip").click();
  await expect(page).toHaveURL(/\/sign-up$/);
  await expect(heading(page, "Create account")).toBeVisible();
  await expect(page.getByText("Create an account to save the shift.")).toHaveCount(0);

  // The pass through Welcome is remembered, so the app's own address now opens Log in.
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);

  // Log in's back chevron starts the pre-auth pages over, and they show at the app's address again.
  await page.getByTestId("auth.back").click();
  await expect(heading(page, "Know what your shift is worth")).toBeVisible();
  await page.goto("/");
  await expect(page).toHaveURL(/\/welcome$/);
  await expect(heading(page, "Know what your shift is worth")).toBeVisible();
});

test("a first visit lands on Welcome when Clerk answers before Home's code has loaded", async ({ page }) => {
  // The order a slow phone can see: Clerk reports the visitor signed out before the router has shown "/".
  await page.route(/\/assets\/_app-[\w-]+\.js$/, async (route) => {
    await page.waitForFunction(() => (window as unknown as { Clerk?: { loaded: boolean } }).Clerk?.loaded === true);
    await route.continue();
  });
  await page.goto("/");
  await expect(heading(page, "Know what your shift is worth")).toBeVisible();
  await expect(page).toHaveURL(/\/welcome$/);
});

test("Home on a missing page takes a first-time visitor to Welcome", async ({ page }) => {
  await page.goto("/no-such-page");
  await page.waitForFunction(() => (window as unknown as { Clerk?: { loaded: boolean } }).Clerk?.loaded === true);
  await page.getByRole("link", { name: "Home" }).click();
  await expect(heading(page, "Know what your shift is worth")).toBeVisible();
  await expect(page).toHaveURL(/\/welcome$/);
});

test("Log in on Welcome opens Log in, and the sign-in and sign-up links still work directly", async ({ page }) => {
  await page.goto("/welcome");
  await page.getByRole("button", { name: "Already have an account? Log in" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(heading(page, "Log in")).toBeVisible();
  await page.goto("/sign-up");
  await expect(heading(page, "Create account")).toBeVisible();
});

test("the currency picked on Welcome follows the demo", async ({ page }) => {
  await page.goto("/welcome");
  await page.getByTestId("onboarding.currency").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
  await shot(page, "onboarding", "currency-picker");
  await dialog.getByRole("radio", { name: "Euro (€)" }).click();
  await expect(page.getByTestId("onboarding.currency")).toContainText("€");
  await page.getByTestId("onboarding.welcome.continue").click();
  await expect(page.getByTestId("onboarding.currency")).toContainText("€");
  await page.getByRole("button", { name: "08:00-16:00" }).click();
  await expect(page.getByText(/Example at €/)).toBeVisible();
});

test("choosing friends' shifts finishes setup and opens Friends", async ({ page, accounts }) => {
  const user = await accounts.create({ onboarded: false });
  await accounts.signIn(page, user);
  await page.goto("/");
  await expect(heading(page, "What do you want first?")).toBeVisible();
  await page.getByRole("button", { name: "See friends' shifts" }).click();
  await expect(heading(page, "Friends")).toBeVisible();
  await expect(page).toHaveURL(/\/friends/);
});

test("finishing setup without a demo shift offers the first shift", async ({ page, accounts }) => {
  const user = await accounts.create({ onboarded: false });
  await accounts.signIn(page, user);
  await page.goto("/");
  await page.getByRole("button", { name: "Calculate my pay" }).click();
  await page.getByRole("textbox", { name: "Job name" }).fill("City Library");
  await page.getByTestId("onboarding.jobBasics.continue").click();
  await page.getByTestId("onboarding.wage.continue").click();
  await expect(heading(page, "Your pay is set up")).toBeVisible();
  await shot(page, "onboarding", "result-ready");
  await page.getByTestId("onboarding.result.finish").click();
  await expect(heading(page, "Home")).toBeVisible();
});

test("each setup screen takes focus once it shows", async ({ page, accounts }) => {
  const user = await accounts.create({ onboarded: false });
  await accounts.signIn(page, user);
  await page.goto("/");
  await page.getByRole("button", { name: "Calculate my pay" }).click();
  await expect(page.getByRole("textbox", { name: "Job name" })).toBeFocused();
  await page.getByRole("textbox", { name: "Job name" }).fill("City Library");
  await page.getByTestId("onboarding.jobBasics.continue").click();
  await expect(heading(page, "What's your hourly wage?")).toBeVisible();
  await expect(page.locator(":focus")).toContainText("What's your hourly wage?");
  await page.getByRole("button", { name: "Back" }).click();
  await expect(heading(page, "Name your first job")).toBeVisible();
  await expect(page.locator(":focus")).toContainText("Name your first job");
});

test.describe("tariff", () => {
  // A Norwegian region: the currency starts as kr and agreements are offered, in English copy.
  test.use({ locale: "en-NO", hasTouch: false });

  test("a user picks a tariff and its rate is saved on the job", async ({ page, accounts }) => {
    const user = await accounts.create({ onboarded: false });
    await accounts.signIn(page, user);
    await page.goto("/");
    await page.getByRole("button", { name: "Calculate my pay" }).click();
    await page.getByRole("textbox", { name: "Job name" }).fill("Warehouse");
    await page.getByTestId("onboarding.jobBasics.continue").click();

    await expect(heading(page, "Choose your wage type")).toBeVisible();
    await shot(page, "onboarding", "wage-type");
    await page.getByRole("button", { name: "Tariff" }).click();
    await expect(page.getByText("Choose your agreement to continue.")).toBeVisible();
    await expect(page.getByTestId("onboarding.wage.continue")).toBeDisabled();

    await page.getByTestId("tariff.agreement").click();
    const agreements = page.getByRole("dialog", { name: "Choose agreement" });
    await settled(agreements);
    await shot(page, "onboarding", "tariff-agreements");
    await agreements.locator('[data-testid^="tariff.family."]').first().click();
    await expect(agreements).toBeHidden();
    const dimensions = page.locator('[data-testid^="tariff.dimension."]').getByRole("combobox");
    for (let i = 0; i < (await dimensions.count()); i++) {
      await expect(dimensions.nth(i)).toBeEnabled();
      await dimensions.nth(i).click();
      const options = page.getByRole("listbox");
      await settled(options);
      await options.getByRole("option").first().click();
      await expect(options).toBeHidden();
    }
    await page.getByTestId("tariff.category-picker").click();
    const categories = page.getByRole("dialog", { name: "Pay category" });
    await settled(categories);
    const category = categories.locator('[data-testid^="tariff.category."]').nth(1);
    const level = Number((await category.getAttribute("data-testid"))!.split(".").at(-1));
    await category.click();
    await expect(categories).toBeHidden();
    await shot(page, "onboarding", "wage-tariff");

    // The hourly wage starts at the level's table rate. A trade certificate supplement raises it,
    // and the job stays on the agreement.
    const wage = page.getByRole("textbox", { name: "Hourly wage" });
    await expect(wage).toBeVisible();
    await expect(page.getByText("If you have a trade certificate supplement or similar, enter the supplement or your whole hourly wage.")).toBeVisible();
    const tableRate = Number(await wage.inputValue());
    const raised = Math.round((tableRate + 18.5) * 100) / 100;
    await wage.fill(raised.toFixed(2));
    // The fixed supplement field follows the wage, and says how far it is above the table rate.
    await expect(page.getByRole("textbox", { name: "Fixed supplement" })).toHaveValue(/^18[.,]50?$/);
    await settleForShot(page, 400);
    await shot(page, "onboarding", "wage-tariff-own-wage");

    await expect(page.getByTestId("onboarding.wage.continue")).toBeEnabled();
    await page.getByTestId("onboarding.wage.continue").click();

    await expect(heading(page, "Your pay is set up")).toBeVisible();
    await expect(page.getByTestId("onboarding.result.assumptions")).toContainText(/30-minute unpaid break on shifts over 5[.,]5 hours/);
    const rows = await serverRows(accounts, user);
    expect(rows.jobs.map((j) => [j.name, j.currency])).toEqual([["Warehouse", "kr"]]);
    expect(rows.snapshots).toHaveLength(1);
    expect(rows.snapshots[0]!.tariff_type_id).toBeTruthy();
    expect(rows.snapshots[0]!.wage_level).toBe(level);
    expect(rows.snapshots[0]!.hourly_wage).toBe(raised);
    expect(rows.snapshots[0]!.wage_addition).toBe(18.5);
    await page.getByTestId("onboarding.result.finish").click();
    await expect(heading(page, "Home")).toBeVisible();
  });
});

/** Waits until a sheet or popup has stopped moving, so a click lands where it is drawn. */
async function settled(locator: import("@playwright/test").Locator) {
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
      { intervals: [150], timeout: 10_000 },
    )
    .toBe(true);
}
