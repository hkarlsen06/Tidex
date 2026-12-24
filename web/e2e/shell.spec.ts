import { randomUUID } from "node:crypto";
import { type BrowserContext, expect, type Page } from "@playwright/test";
import { type Accounts, api, settleForShot, shot, type TestUser, test } from "./fixtures";

const PAYROLL = "2026-11";
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
const nav = (page: Page) => page.getByRole("navigation", { name: "Main" }).locator("visible=true");

const now = new Date();
/** The button names itself by what it shows, which is the short month on a narrow pill. */
const pager = (page: Page, offset: number) => {
  const date = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const month = (style: "long" | "short") => new Intl.DateTimeFormat("en-US", { month: style }).format(date);
  const year = date.getFullYear();
  return page.getByRole("button", { name: new RegExp(`^(${month("long")}|${month("short")}) (${year}|${String(year).slice(2)})$`) });
};

/**
 * The app fetches some code after the first screen shows, and a chunk that fails to load offline
 * blanks the page, so go offline only once the page's requests are done.
 */
async function goOffline(page: Page, context: BrowserContext) {
  await page.waitForLoadState("networkidle");
  await context.setOffline(true);
}

/** A job and a shift this month, so Home, Schedule and Stats all have something to show. */
async function seedMonth(accounts: Accounts, user: TestUser) {
  await accounts.seed(user, async (convex, userId) => {
    const job = randomUUID();
    const base = { expected_user_id: userId, payroll_revision: PAYROLL };
    await convex.mutation(api.jobs.insert, { ...base, row: { id: job, name: "Harbor Cafe", is_default: true } });
    await convex.mutation(api.wageSnapshots.insert, {
      ...base,
      row: { id: randomUUID(), job_id: job, hourly_wage: 200, supplements: { rules: [] }, overtime: {} },
    });
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
    await convex.mutation(api.userShifts.insert, { ...base, row: { id: randomUUID(), job_id: job, shift_date: day, start_time: "08:00", end_time: "12:00" } });
  });
}

test("a connection lost for longer than a session token keeps the app and what was typed in it", { tag: "@clerk" }, async ({ page, accounts, context }, info) => {
  test.skip(!info.project.name.startsWith("desktop"), "The session doesn't depend on width, and the wait is long.");
  test.setTimeout(240_000);
  const user = await accounts.create();
  await accounts.signIn(page, user);
  await page.goto("/settings/feedback");
  const field = page.getByRole("textbox", { name: "Feedback" });
  await field.fill("The harbor shift list is great");

  // Clerk's session token lasts a minute, and offline there is no new one to get. Offline in
  // Playwright leaves Clerk's own requests through, so those are cut too.
  const clerk = (url: URL) => url.hostname.includes("clerk");
  await page.waitForLoadState("networkidle");
  await context.route(clerk, (route) => route.abort());
  await context.setOffline(true);
  await expect(page.getByTestId("sync-pill")).toContainText("Offline");
  await page.waitForTimeout(100_000);
  await expect(heading(page, "Feedback")).toBeVisible();
  await expect(field).toHaveValue("The harbor shift list is great");

  // Back online the same session carries on, and the text is sent.
  await context.unroute(clerk);
  await context.setOffline(false);
  await expect(page.getByTestId("sync-pill")).toHaveCount(0, { timeout: 60_000 });
  await page.getByRole("button", { name: "Send Feedback" }).click();
  await expect(page.getByText("Thank you for your feedback!")).toBeVisible();
});

test("the sync pill and the screens that need the server follow the connection", async ({ page, accounts, context }) => {
  const user = await accounts.create();
  await accounts.signIn(page, user);
  const pill = page.getByTestId("sync-pill");

  await page.goto("/settings/profile");
  await expect(heading(page, "Account")).toBeVisible();
  await expect(pill).toHaveCount(0);
  await goOffline(page, context);
  await expect(pill).toContainText("Offline");
  await expect(pill.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(page.getByText("Connect to the internet to edit profile details.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Name/ })).toBeDisabled();
  await shot(page, "shell", "offline-profile");
  await context.setOffline(false);
  await expect(pill).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Name/ })).toBeEnabled();

  await page.goto("/settings/security");
  await expect(heading(page, "Login and security")).toBeVisible();
  await goOffline(page, context);
  await expect(page.getByText("Connect to the internet to manage security settings.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Password/ })).toBeDisabled();
  await shot(page, "shell", "offline-security");
  await context.setOffline(false);
  await expect(page.getByRole("button", { name: /^Password/ })).toBeEnabled();

  await page.goto("/settings/feedback");
  await page.getByRole("textbox", { name: "Feedback" }).fill("A suggestion");
  await expect(page.getByRole("button", { name: "Send Feedback" })).toBeEnabled();
  await goOffline(page, context);
  await expect(page.getByText("Connect to the internet to send feedback.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send Feedback" })).toBeDisabled();
  await shot(page, "shell", "offline-feedback");
  await context.setOffline(false);
  await expect(page.getByRole("button", { name: "Send Feedback" })).toBeEnabled();
});

test("the share and chat notices failing to load, as offline, leave the app on screen", async ({ page, accounts }) => {
  await page.route(/\/(ShareNotices|PendingInvite|ChatNotifications)-[\w-]+\.js$/, (route) => route.abort("internetdisconnected"));
  const user = await accounts.create();
  await seedMonth(accounts, user);
  await accounts.signIn(page, user);
  await page.goto("/");
  await expect(heading(page, "Home")).toBeVisible();
  await expect(nav(page).getByRole("link", { name: "Schedule" })).toBeVisible();
  await nav(page).getByRole("link", { name: "Schedule" }).click();
  await expect(heading(page, "Schedule")).toBeVisible();
});

test("tapping the open tab again goes to this month, and Shifts scrolls up first", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedMonth(accounts, user);
  await accounts.signIn(page, user);

  await page.goto("/");
  await expect(heading(page, "Home")).toBeVisible();
  await page.getByRole("button", { name: "Previous month" }).first().click();
  await expect(pager(page, -1)).toBeVisible();
  await nav(page).getByRole("link", { name: "Home", exact: true }).click();
  await expect(pager(page, 0)).toBeVisible();

  await nav(page).getByRole("link", { name: "Stats", exact: true }).click();
  await expect(heading(page, "Stats")).toBeVisible();
  await page.getByRole("button", { name: "Previous month" }).first().click();
  await expect(pager(page, -1)).toBeVisible();
  await nav(page).getByRole("link", { name: "Stats", exact: true }).click();
  await expect(pager(page, 0)).toBeVisible();

  await nav(page).getByRole("link", { name: "Schedule", exact: true }).click();
  await expect(heading(page, "Schedule")).toBeVisible();
  await page.getByRole("button", { name: "Previous month" }).first().click();
  await expect(pager(page, -1)).toBeVisible();
  // A list scrolls to the top on the first tap and goes to today on the next; the grid goes straight to today.
  const schedule = nav(page).getByRole("link", { name: "Schedule", exact: true });
  await schedule.click();
  if ((await pager(page, 0).count()) === 0) await schedule.click();
  await expect(pager(page, 0)).toBeVisible();
  // Only the list marks today; narrower screens show the grid until the person switches.
  if ((page.viewportSize()?.width ?? 0) >= 1024) await expect(page.locator("[data-today]").first()).toBeVisible();
});

test("the tab bar floats clear of the edges and the month picker sits the same distance above it on every tab", async ({ page, accounts }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 768, "the tab bar is the phone layout");
  const user = await accounts.create();
  await seedMonth(accounts, user);
  await accounts.signIn(page, user);

  const gaps: number[] = [];
  for (const [path, title] of [["/", "Home"], ["/stats", "Stats"], ["/schedule", "Schedule"]] as const) {
    await page.goto(path);
    await expect(heading(page, title)).toBeVisible();
    const picker = (await pager(page, 0).locator("..").boundingBox())!;
    const bar = (await nav(page).boundingBox())!;
    gaps.push(bar.y - (picker.y + picker.height));
  }
  expect(gaps).toEqual([8, 8, 8]);

  const { width, height } = page.viewportSize()!;
  const bar = (await nav(page).boundingBox())!;
  expect(bar.x).toBeGreaterThanOrEqual(16);
  expect(width - (bar.x + bar.width)).toBeGreaterThanOrEqual(16);
  expect(height - (bar.y + bar.height)).toBeGreaterThanOrEqual(8);
  for (const link of await nav(page).getByRole("link").all()) {
    const box = (await link.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  await expect(nav(page).getByRole("link", { name: "Schedule", exact: true })).toHaveAttribute("aria-current", "page");
});

test("the controls above the tab bar keep to the tab bar's side edges, also where the bar stops widening", async ({ page, accounts }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 768, "the tab bar is the phone layout");
  const user = await accounts.create();
  await seedMonth(accounts, user);
  await accounts.signIn(page, user);

  for (const width of [360, 390, 700]) {
    await page.setViewportSize({ width, height: 800 });
    for (const [path, title] of [["/", "Home"], ["/stats", "Stats"], ["/schedule", "Schedule"]] as const) {
      await page.goto(path);
      await expect(heading(page, title)).toBeVisible();
      await expect(pager(page, 0)).toBeVisible();
      const bar = (await nav(page).boundingBox())!;
      const controls = await pager(page, 0).evaluate((pill) => {
        let dock: Element | null = pill;
        while (dock && getComputedStyle(dock).position !== "fixed") dock = dock.parentElement;
        const box = dock!.firstElementChild!.getBoundingClientRect();
        return { x: box.x, right: box.right };
      });
      expect(controls.x, `${title} at ${width}`).toBeCloseTo(bar.x, 0);
      expect(controls.right, `${title} at ${width}`).toBeCloseTo(bar.x + bar.width, 0);
    }
  }
});

for (const [locale, months] of [["en-US", [["september", 8], ["december", 11]]], ["nb-NO", [["september", 8], ["desember", 11]]]] as const) {
  test.describe(`the month label in ${locale}`, () => {
    test.use({ locale });

    test("shows the full month whenever it fits, else the short one, and never runs past the pill", async ({ page, accounts }) => {
      test.skip(!page.viewportSize() || page.viewportSize()!.width >= 768, "the pill is narrow on the phone layout");
      const user = await accounts.create();
      await seedMonth(accounts, user);
      await accounts.signIn(page, user);

      const button = page.locator("button[aria-haspopup=dialog][aria-description]:visible").first();
      const step = (direction: "preceding" | "following") => button.locator(`xpath=${direction}-sibling::*[1]`);
      for (const [path, title] of [["/", "Home"], ["/stats", "Stats"], ["/schedule", "Schedule"]] as const) {
        for (const [name, month] of months) {
          await page.setViewportSize({ width: 390, height: 800 });
          await page.goto(path);
          await expect(button).toBeVisible();
          const delta = month - new Date().getMonth();
          for (let i = 0; i < Math.abs(delta); i++) await step(delta < 0 ? "preceding" : "following").click();
          await expect.poll(async () => `${await button.getAttribute("aria-label")} ${await button.getAttribute("aria-description")}`).toMatch(new RegExp(`${name} 20`, "i"));
          for (const width of [390, 360, 390]) {
            await page.setViewportSize({ width, height: 800 });
            const fit = () =>
              button.evaluate((el) => {
                const meter = el.querySelector("[aria-hidden]")!;
                const full = meter.children[0]!.getBoundingClientRect().width <= el.clientWidth - 8;
                const shown = [...el.children].filter((child) => !child.hasAttribute("aria-hidden")).at(-1) as HTMLElement;
                const [inner, outer] = [shown.getBoundingClientRect(), el.getBoundingClientRect()];
                return { full, shown: shown.innerText, over: shown.scrollWidth > shown.clientWidth || inner.right > outer.right + 0.5 || inner.left < outer.left - 0.5 };
              });
            const where = `${title} at ${width}, ${name}`;
            await expect.poll(async () => (await fit()).shown.toLowerCase().startsWith(name), where).toBe((await fit()).full);
            await expect.poll(async () => (await fit()).over, `${where} runs past the pill`).toBe(false);
            // Stats shares its row with the Month and Year switch, so its pill is too narrow for the full month even at 390.
            if (width === 390 && title !== "Stats") expect((await fit()).full, `${where} has room for the full month`).toBe(true);
          }
        }
      }
    });
  });
}

test("each screen names the tab and announces itself", async ({ page, accounts }) => {
  const user = await accounts.create();
  await accounts.signIn(page, user);
  await page.goto("/settings/notifications");
  await expect(heading(page, "Notifications")).toBeVisible();
  await expect(page).toHaveTitle("Notifications · Tidex");
  await expect(page.getByTestId("route-announcer")).toHaveText("Notifications");

  await nav(page).getByRole("link", { name: "Schedule", exact: true }).click();
  await expect(page).toHaveTitle("Schedule · Tidex");
  await expect(page.getByTestId("route-announcer")).toHaveText("Schedule");

  // The Profile tab shows the first name, and says what it is.
  await expect(nav(page).getByRole("link", { name: `${user.firstName}, Profile` })).toBeVisible();
});

test("the maintenance screen shows the operator's text, and Retry checks again", async ({ page, accounts }) => {
  const user = await accounts.create();
  await accounts.signIn(page, user);
  let maintenance = true;
  const maintenanceMessage = { en: "We are moving Tidex tonight and are back by 07:00.", nb: "Vi flytter Tidex i natt." };
  await page.route("https://tidex.no/app-config.json", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ maintenance, maintenanceMessage }),
    }),
  );
  await page.goto("/");
  await expect(heading(page, "Tidex is being updated")).toBeVisible();
  await expect(page.getByText(maintenanceMessage.en)).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await shot(page, "shell", "maintenance");
  maintenance = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(heading(page, "Home")).toBeVisible();
});

test("the Log in screen blocks every tap while a request runs", async ({ page, accounts }) => {
  const user = await accounts.create();
  await page.route("**/v1/client/sign_ins**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await route.continue();
  });
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Email" }).click();
  await page.getByRole("textbox", { name: "Email" }).fill(user.email);
  await page.getByRole("textbox", { name: "Enter your password" }).fill(user.password);
  await page.getByRole("button", { name: "Log in" }).click();
  const overlay = page.getByTestId("loading-overlay");
  await expect(overlay).toBeVisible();
  await shot(page, "shell", "login-loading");
  const blocked = await page.evaluate(() => {
    const link = [...document.querySelectorAll("a")].find((a) => a.textContent?.includes("Create account"));
    const box = link!.getBoundingClientRect();
    return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest("[data-testid=loading-overlay]") !== null;
  });
  expect(blocked).toBe(true);
});

test("a wide dialog dims the page, and a date field draws one box", async ({ page, accounts }) => {
  const user = await accounts.create();
  await accounts.signIn(page, user);

  await page.goto("/settings/data");
  await page.getByRole("radio", { name: "Custom period" }).click();
  const from = page.getByRole("group", { name: "From" });
  await from.getByRole("spinbutton").first().click();
  await expect(from).toHaveCSS("border-top-width", "0px");
  await expect(from).toHaveCSS("outline-style", "none");
  await shot(page, "shell", "date-field");

  await page.goto("/settings/security");
  await page.getByRole("button", { name: /^Password/ }).click();
  const dialog = page.getByRole("dialog", { name: "Change password" });
  await expect(dialog).toBeVisible();
  const wide = (page.viewportSize()?.width ?? 0) >= 768;
  if (wide) await expect(page.locator("[data-slot=dialog-backdrop]")).toBeVisible();
  await settleForShot(page, 500);
  await shot(page, "shell", "dialog");
});
