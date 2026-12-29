import { randomUUID } from "node:crypto";
import { ConvexHttpClient } from "convex/browser";
import { type Page } from "@playwright/test";
import { type Accounts, api, expect, makeAdmin, PAYROLL, sessionToken, shot, test } from "./fixtures";
import { CONVEX_URL } from "./env";

const heading = (page: Page, name: string | RegExp, level = 1) => page.getByRole("heading", { level, name });
const nav = (page: Page) => page.getByRole("navigation", { name: "Main" }).locator("visible=true");
const adminTabs = (page: Page) => page.getByRole("navigation", { name: "Admin sections" });

/** The user the browser session's token acts as: the web session's own view of the backend. */
async function sessionView(page: Page) {
  const convex = new ConvexHttpClient(CONVEX_URL);
  convex.setAuth(await sessionToken(page));
  const user = (await convex.query(api.users.current, {})) as { email: string; is_impersonating: boolean };
  const jobs = (await convex.query(api.jobs.list, { payroll_revision: PAYROLL })) as { name: string }[];
  return { email: user.email, impersonating: user.is_impersonating, jobs: jobs.map((j) => j.name) };
}

/** A user who never accepted the terms or finished onboarding, with a job of their own and a distinct name. */
async function seedTarget(accounts: Accounts, jobName: string, feedback?: string) {
  const target = await accounts.create({ terms: false, onboarded: false, firstName: "Bjørn", lastName: "Impersonert" });
  const tidexId = await accounts.seed(target, async (convex, id) => {
    await convex.mutation(api.jobs.insert, { row: { id: randomUUID(), name: jobName }, expected_user_id: id, payroll_revision: PAYROLL });
    if (feedback) await convex.mutation(api.feedback.submit, { message: feedback });
    return id;
  });
  return { target, tidexId };
}

test("an admin opens stats and users, impersonates a user who has not accepted terms, and stops", async ({ page, accounts }) => {
  const jobName = `Bakeri ${randomUUID().slice(0, 6)}`;
  const admin = await accounts.create();
  await makeAdmin(accounts, admin);
  const { target, tidexId } = await seedTarget(accounts, jobName);
  // Test accounts have a "+" in their address, which the stats leave out unless an admin counts them.
  await accounts.seed(admin, (convex) => convex.mutation(api.admin.setLeftOutOfStats, { target_user_id: tidexId, left_out: false }));

  await accounts.signIn(page, admin);
  await page.goto("/settings/admin");
  await expect(heading(page, "Admin")).toBeVisible();
  await expect(page.getByText("Users who opened the app")).toBeVisible();
  await shot(page, "admin", "overview");

  // Stats: a number opens the people it counts, one of them opens their account, and Back returns to the number.
  await adminTabs(page).getByRole("link", { name: "Stats" }).click();
  await expect(heading(page, "Worth a look", 2)).toBeVisible();
  await expect(heading(page, "What people use", 2)).toBeVisible();
  await shot(page, "admin", "stats");
  await page.getByRole("radio", { name: "7 days" }).click();
  await expect(page).toHaveURL(/days=7/);
  await page.getByRole("button", { name: /^New accounts/ }).click();
  await expect(heading(page, "New accounts", 2)).toBeVisible();
  const counted = page.getByRole("region", { name: "Newest first" }).getByRole("button").filter({ hasText: target.email });
  await expect(counted).toBeVisible();
  await shot(page, "admin", "stat-detail");
  await counted.click();
  await expect(heading(page, "Bjørn Impersonert", 2)).toBeVisible();
  // Left out of the stats, they are gone from the number on the way back.
  await page.getByRole("button", { name: "Leave out of stats" }).click();
  await expect(page.getByText("Not in stats", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Count in stats" })).toBeVisible();
  await page.getByRole("button", { name: "Stats", exact: true }).or(page.getByRole("link", { name: "Back", exact: true })).locator("visible=true").first().click();
  await expect(heading(page, "New accounts", 2)).toBeVisible();
  await expect(page).toHaveURL(/days=7/);
  await expect(counted).toHaveCount(0);

  // Users: search, open the account, see their detail.
  await adminTabs(page).getByRole("link", { name: "Users" }).click();
  await page.getByRole("searchbox", { name: "Search users" }).fill(target.email);
  // The list keeps the previous results until the search answers; click only once it holds the one match.
  await expect(page.getByText("1 user", { exact: true })).toBeVisible();
  const row = page.getByRole("button", { name: /Bjørn Impersonert/ }).first();
  await expect(row).toBeVisible();
  await shot(page, "admin", "users");
  await row.click();
  await expect(heading(page, "Bjørn Impersonert", 2)).toBeVisible();
  await expect(page.locator("dd", { hasText: target.email })).toBeVisible();
  await expect(page.getByText("Wage setup").or(page.getByText("No jobs or wages set up."))).toBeVisible();
  await shot(page, "admin", "user-detail");

  // Impersonation needs a reason of at least 5 characters.
  const start = page.getByRole("button", { name: "Impersonate" });
  await expect(start).toBeDisabled();
  await page.getByRole("textbox", { name: "Reason" }).fill("abc");
  await expect(start).toBeDisabled();
  await page.getByRole("textbox", { name: "Reason" }).fill("Support case: calendar feed");
  await expect(start).toBeEnabled();
  expect(await sessionView(page)).toMatchObject({ email: admin.email, impersonating: false });
  await start.click();

  // The target never accepted the terms or finished onboarding, and the app still opens, with the banner.
  const banner = page.getByRole("region", { name: "Impersonating: Bjørn Impersonert" });
  await expect(banner).toBeVisible();
  await expect(banner.getByText(/Expires in/)).toBeVisible();
  await expect(heading(page, "Home")).toBeVisible();
  await expect(nav(page).getByRole("link", { name: "Bjørn, Profile", exact: true })).toBeVisible();
  await shot(page, "admin", "banner");
  expect(await sessionView(page)).toEqual({ email: target.email, impersonating: true, jobs: [jobName] });

  // Every screen keeps the banner, and the admin area is hidden while acting as someone else.
  await nav(page).getByRole("link", { name: "Schedule", exact: true }).click();
  await expect(banner).toBeVisible();
  await page.goto("/settings/admin");
  await expect(page.getByRole("heading", { name: "This page does not exist" })).toBeVisible();
  await expect(banner).toBeVisible();

  // The name and email are saved through the admin's own sign-in, so neither can be edited as someone else.
  await page.goto("/settings/profile");
  await expect(page.getByRole("button", { name: /^Name/ })).toBeDisabled();
  await expect(page.getByText(target.email)).toBeVisible();
  await expect(page.getByText(admin.email)).toBeHidden();

  // The sign-in is the admin's own too: no logging out their other devices, no changing their password or connected accounts.
  const locked = page.getByText("Not available while you are impersonating a user.");
  await expect(page.getByRole("button", { name: "Log out everywhere", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Log out", exact: true })).toBeEnabled();
  await page.goto("/settings/security");
  await expect(heading(page, "Login and security")).toBeVisible();
  await expect(locked).toBeVisible();
  for (const name of [/^Password/, /^Google/, /^Apple/]) await expect(page.getByRole("button", { name })).toBeDisabled();
  await shot(page, "admin", "security-locked");

  // Stop: the admin is back with their own data.
  await banner.getByRole("button", { name: "Stop impersonating" }).click();
  await expect(banner).toBeHidden();
  await expect(heading(page, "Home")).toBeVisible();
  await expect(nav(page).getByRole("link", { name: `${admin.firstName}, Profile`, exact: true })).toBeVisible();
  expect(await sessionView(page)).toEqual({ email: admin.email, impersonating: false, jobs: [] });
  await page.goto("/settings/admin");
  await expect(heading(page, "Admin")).toBeVisible();
});

test("an impersonation that ends elsewhere sends the admin Home, not back to the target's screen", async ({ page, accounts }) => {
  const admin = await accounts.create();
  await makeAdmin(accounts, admin);
  const { tidexId } = await seedTarget(accounts, "Bakeri");
  await accounts.signIn(page, admin);
  await expect(heading(page, "Home")).toBeVisible();

  // Another tab or the scheduled expiry ends the session: the same Clerk session's token does it here.
  const elsewhere = new ConvexHttpClient(CONVEX_URL);
  elsewhere.setAuth(await sessionToken(page));
  const { session } = (await elsewhere.mutation(api.impersonation.start, { target_user_id: tidexId, reason: "Support case: calendar feed" })) as { session: { id: string } };
  const banner = page.getByRole("region", { name: "Impersonating: Bjørn Impersonert" });
  await expect(banner).toBeVisible();

  await nav(page).getByRole("link", { name: "Schedule", exact: true }).click();
  // Wait for the screen, not only the URL, because the app acts on the route it has finished loading.
  await expect(heading(page, "Schedule")).toBeVisible();
  await elsewhere.mutation(api.impersonation.stop, { session_id: session.id });
  await expect(banner).toBeHidden();
  await expect(heading(page, "Home")).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test("an admin answers feedback and previews a broadcast audience", async ({ page, accounts }) => {
  const admin = await accounts.create();
  await makeAdmin(accounts, admin);
  const complaint = `The calendar feed shows my shifts an hour late (${randomUUID().slice(0, 6)}).`;
  const { target } = await seedTarget(accounts, "Kafé", complaint);
  await accounts.signIn(page, admin);

  await page.goto("/settings/admin/feedback");
  const item = page.getByRole("button", { name: complaint });
  await expect(item).toBeVisible();
  await shot(page, "admin", "feedback");
  await item.click();
  await page.getByRole("textbox", { name: "Write a reply" }).fill("Thanks, we are looking into it.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText(/Replied .*Sending again replaces it/)).toBeVisible();

  await page.goto("/settings/admin/broadcast");
  await expect(heading(page, "Recent", 2)).toBeVisible();
  // Everyone and Active show the size of the audience before sending.
  await expect(page.getByText("Recipients", { exact: true }).locator("xpath=following-sibling::*").first()).toHaveText(/^\d[\d,]*$/);
  await page.getByRole("radio", { name: "Specific" }).click();
  await expect(page.getByText("Pick at least one recipient.")).toBeVisible();
  await page.getByRole("searchbox", { name: "Name, email or ID" }).fill(target.email);
  await page.getByRole("button", { name: /Bjørn Impersonert/ }).click();
  await expect(page.getByRole("list", { name: "Chosen recipients" })).toContainText("Bjørn Impersonert");
  await expect(page.getByText("Fill in the English title and message.")).toBeVisible();
  await shot(page, "admin", "broadcast");

  await page.goto("/settings/admin/reports");
  await expect(page.getByText(/\d+ reports$/)).toBeVisible();
  await shot(page, "admin", "reports");
  await page.goto("/settings/admin/shares");
  await expect(page.getByText(/\d+ shares$/)).toBeVisible();
  await shot(page, "admin", "shares");
  await page.goto("/settings/admin/audit");
  await expect(page.getByRole("searchbox", { name: "Search audit log" })).toBeVisible();
  await expect(page.getByText("Grant admin").first()).toBeVisible();
  await shot(page, "admin", "audit");
});

test("a non-admin gets no admin page and no admin data", async ({ page, accounts }) => {
  const user = await accounts.create();
  await accounts.signIn(page, user);
  await page.goto("/settings/admin");
  await expect(page.getByRole("heading", { name: "This page does not exist" })).toBeVisible();
  await expect(heading(page, "Admin")).toHaveCount(0);

  const error = await accounts.seed(user, async (convex) => {
    try {
      await convex.query(api.admin.listUsers, { page: 1, per_page: 1 });
      return null;
    } catch (e) {
      return String(e);
    }
  });
  expect(error).toContain("Admin access required");
});
