import { expect, type Page } from "@playwright/test";
import { clerkApi, newEmail, shot, TEST_CODE, TEST_PASSWORD, test } from "./fixtures";

const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });

/** The shell's tab links: the bottom bar on phones, the sidebar from 768 px. */
const nav = (page: Page) => page.getByRole("navigation", { name: "Main" }).locator("visible=true");

test("sign up with an email code ends in onboarding", { tag: "@clerk" }, async ({ page, accounts }) => {
  await page.goto("/sign-up");
  await expect(heading(page, "Create account")).toBeVisible();
  await shot(page, "auth", "sign-up");

  await page.getByRole("button", { name: "Email" }).click();
  await page.getByRole("textbox", { name: "First name" }).fill("Ada");
  await page.getByRole("textbox", { name: "Last name" }).fill("Testesen");
  await page.getByRole("textbox", { name: "Email" }).fill(accounts.email());
  await page.getByRole("textbox", { name: "At least 8 characters" }).fill("tidex-e2e-Passord-42");
  await shot(page, "auth", "sign-up-form");
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(heading(page, "Check your email")).toBeVisible();
  await shot(page, "auth", "sign-up-code");
  await page.getByRole("textbox", { name: /code/i }).fill(TEST_CODE);

  // Sign up recorded the terms, so the new account goes straight to onboarding.
  await expect(heading(page, "What do you want first?")).toBeVisible();
  await expect(page).toHaveURL(/\/onboarding$/);
});

test("sign in with a password, keep the destination, then sign out", { tag: "@clerk" }, async ({ page, accounts }) => {
  const user = await accounts.create();
  await page.goto("/settings/data");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(heading(page, "Log in")).toBeVisible();
  await shot(page, "auth", "login");

  await page.getByRole("button", { name: "Email" }).click();
  await page.getByRole("textbox", { name: "Email" }).fill(user.email);
  await page.getByRole("textbox", { name: "Enter your password" }).fill(user.password);
  await page.getByRole("button", { name: "Log in" }).click();

  // A new browser may be asked for an emailed code (Clerk client trust).
  const code = page.getByRole("textbox", { name: /code/i });
  await expect(code.or(heading(page, "Shift report"))).toBeVisible();
  if (await code.isVisible()) await code.fill(TEST_CODE);
  await expect(heading(page, "Shift report")).toBeVisible();
  await expect(page).toHaveURL(/\/settings\/data$/);

  await nav(page).getByRole("link", { name: user.firstName }).click();
  await expect(heading(page, "Account & Settings")).toBeVisible();
  await page.getByRole("link", { name: /^Account:/ }).click();
  await page.getByRole("button", { name: "Log out", exact: true }).click();
  await expect(heading(page, "Log in")).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("logging in offline says the connection is down", async ({ page, context }) => {
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Email" }).click();
  await page.getByRole("textbox", { name: "Email" }).fill(newEmail());
  await page.getByRole("textbox", { name: "Enter your password" }).fill(TEST_PASSWORD);
  await context.setOffline(true);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Couldn't reach the server" })).toBeVisible();
});

test("a session ended from elsewhere keeps its screen for that account, not the next one on the tab", { tag: "@clerk" }, async ({ page, accounts }) => {
  const [first, second] = await Promise.all([accounts.create(), accounts.create({ firstName: "Bea" })]);
  await accounts.signIn(page, first);
  await page.goto("/settings/data");
  await expect(heading(page, "Shift report")).toBeVisible();

  // "Log out everywhere" on another device; the tab learns it on its next token refresh.
  type ClerkWindow = { Clerk: { session: { id: string; getToken(options: { skipCache: boolean }): Promise<string | null> } } };
  const sessionId = await page.evaluate(() => (window as unknown as ClerkWindow).Clerk.session.id);
  await clerkApi("POST", `/sessions/${sessionId}/revoke`);
  await page.evaluate(() => (window as unknown as ClerkWindow).Clerk.session.getToken({ skipCache: true }).catch(() => null));
  await expect(heading(page, "Log in")).toBeVisible();

  await accounts.signIn(page, second);
  await expect(heading(page, "Home")).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test("the terms gate comes before the app", async ({ page, accounts }) => {
  const user = await accounts.create({ terms: false });
  await accounts.signIn(page, user);
  await page.goto("/");
  await expect(heading(page, "Terms and Privacy")).toBeVisible();
  await shot(page, "auth", "terms");
  await page.getByRole("button", { name: "Accept and Continue" }).click();
  await expect(heading(page, "Home")).toBeVisible();
});

test("the lists are asked for while the user is still unknown, behind the splash", async ({ page, accounts }) => {
  const user = await accounts.create();
  await accounts.signIn(page, user);

  // From the request for users:current on, nothing the server sends reaches the tab until the test lets it.
  let holding = false;
  let released = false;
  const held: (() => void)[] = [];
  const asked = new Set<string>();
  await page.routeWebSocket(/\/api\/.*sync/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((message) => {
      const { modifications = [] } = JSON.parse(String(message)) as { modifications?: { type: string; udfPath?: string }[] };
      for (const { type, udfPath } of modifications) if (type === "Add" && udfPath) asked.add(udfPath);
      if (asked.has("users:current") && !released) holding = true;
      server.send(message);
    });
    server.onMessage((message) => (holding ? held.push(() => ws.send(message)) : ws.send(message)));
  });
  await page.goto("/");

  const lists = ["events:list", "jobs:list", "payrollAdjustments:list", "recurringShifts:list", "userShifts:list", "wageSnapshots:list"];
  await expect.poll(() => [...asked].filter((name) => name.endsWith(":list")).sort()).toEqual(lists);
  expect(asked).toContain("userSettings:mine");
  await expect.poll(() => held.length).toBeGreaterThan(0);
  await expect(page.getByRole("status", { name: "Loading" })).toBeVisible();
  await expect(heading(page, "Home")).toBeHidden();

  released = true;
  holding = false;
  for (const send of held) send();
  await expect(heading(page, "Home")).toBeVisible();
});

test("tabs reach every main screen", async ({ page, accounts }) => {
  const user = await accounts.create();
  await accounts.signIn(page, user);
  await page.goto("/");
  await expect(heading(page, "Home")).toBeVisible();
  await shot(page, "shell", "home");

  for (const [tab, title] of [
    ["Schedule", "Schedule"],
    ["Stats", "Stats"],
    ["Friends", "Friends"],
    [`${user.firstName}, Profile`, "Account & Settings"],
    ["Home", "Home"],
  ]) {
    await nav(page).getByRole("link", { name: tab, exact: true }).click();
    await expect(heading(page, title)).toBeVisible();
  }
  await nav(page).getByRole("link", { name: "Schedule", exact: true }).click();
  await shot(page, "shell", "schedule");
});
