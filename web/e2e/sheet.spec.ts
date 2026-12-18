import { randomUUID } from "node:crypto";
import { expect, type Locator, type Page } from "@playwright/test";
import type { ConvexHttpClient } from "convex/browser";
import { api, type TestUser, test } from "./fixtures";

// Phone bottom sheets on a touch screen, where @ui-sdk moves them with its scroll-snap driver
// (patched in patches/@ui-sdk%2Fcore@*.patch). Wider screens show dialogs instead.
test.skip(({ viewport }) => (viewport?.width ?? 0) >= 768, "bottom sheets are for phone widths");

const PAYROLL = "2026-11";

type Accounts = { seed: <T>(user: TestUser, run: (convex: ConvexHttpClient, id: string) => Promise<T>) => Promise<T> };

async function seedJob(accounts: Accounts, user: TestUser) {
  await accounts.seed(user, async (convex, userId) => {
    const job = randomUUID();
    await convex.mutation(api.jobs.insert, {
      row: { id: job, name: "Harbor Cafe", is_default: true, sort_order: 0, currency: "kr", payroll_day: 15 },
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
      },
      expected_user_id: userId,
      payroll_revision: PAYROLL,
    });
  });
}

async function savedBreakMethod(accounts: Accounts, user: TestUser) {
  return await accounts.seed(user, async (convex) => {
    const snapshots = (await convex.query(api.wageSnapshots.list, { payroll_revision: PAYROLL })) as { from_date?: string | null; break_method: string }[];
    return snapshots.sort((a, b) => String(a.from_date ?? "").localeCompare(String(b.from_date ?? ""))).at(-1)?.break_method;
  });
}

/** Waits until the sheet has stopped moving, so a tap lands inside it. */
async function settled(dialog: Locator) {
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
}

/** Opens the "Break deduction" change for the seeded job with taps, as on a phone. */
async function openBreakEditor(page: Page) {
  await page.goto("/settings/jobs");
  await page.getByRole("button", { name: /^Harbor Cafe\b/ }).tap();
  await page.getByRole("button", { name: "Something here has changed" }).tap();
  const checklist = page.getByRole("dialog", { name: "What changed?" });
  await settled(checklist);
  await checklist.getByText("Break deduction", { exact: true }).tap();
  await checklist.getByRole("button", { name: "Continue" }).tap();
  await expect(checklist).toBeHidden();
  const editor = page.getByRole("dialog");
  await settled(editor);
  return editor;
}

test("a sheet that grew after a tap stays open when a busy phone turns sideways and back", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedJob(accounts, user);
  await accounts.signIn(page, user);
  const editor = await openBreakEditor(page);
  await editor.getByRole("switch", { name: "Break deduction" }).tap();
  await settled(editor);

  // A slow phone: a long task right after the screen shrinks, so the screen is tall again
  // before the sheet's own scroll to its new size has finished. The sheet used to read that
  // moment as a swipe to closed and close itself.
  await editor.evaluate((sheet) => {
    const host = sheet.parentElement!;
    let blocked = false;
    new ResizeObserver(() => {
      if (blocked || host.clientHeight > 600) return;
      blocked = true;
      const end = performance.now() + 400;
      while (performance.now() < end);
    }).observe(host);
  });
  const cdp = await page.context().newCDPSession(page);
  const screen = { width: 360, deviceScaleFactor: 1, mobile: false };
  await cdp.send("Emulation.setDeviceMetricsOverride", { ...screen, height: 200 });
  await page.waitForTimeout(150);
  await cdp.send("Emulation.setDeviceMetricsOverride", { ...screen, height: 780 });
  await page.waitForTimeout(1_000);

  await expect(editor).toBeVisible();
  await settled(editor);
  await editor.getByRole("button", { name: "Save" }).tap();
  await expect(editor).toBeHidden();
  expect(await savedBreakMethod(accounts, user)).not.toBe("none");
});

test("a sheet that grows while a finger rests on it keeps Save on screen", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedJob(accounts, user);
  await accounts.signIn(page, user);
  const editor = await openBreakEditor(page);
  const save = editor.getByRole("button", { name: "Save" });
  const breaks = editor.getByRole("switch", { name: "Break deduction" });

  // A thumb rests on the sheet's title while the switch turns on and the sheet grows.
  const title = (await editor.getByRole("heading").first().boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: title.x + 20, y: title.y + title.height / 2, id: 1 }] });
  await breaks.focus();
  await page.keyboard.press("Space");
  await expect(breaks).toBeChecked();
  await page.waitForTimeout(300);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });

  await settled(editor);
  await expect(save).toBeInViewport({ ratio: 1 });
  await save.tap();
  await expect(editor).toBeHidden();
  expect(await savedBreakMethod(accounts, user)).not.toBe("none");
});
