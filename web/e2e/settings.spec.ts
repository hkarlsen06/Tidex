import { randomUUID } from "node:crypto";
import { deflateSync } from "node:zlib";
import { expect, type Locator, type Page } from "@playwright/test";
import { api, shot, test } from "./fixtures";

// Headless Chromium answers "denied" for notifications.
// These journeys are about a browser nobody has asked yet.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Notification, "permission", { get: () => "default", configurable: true }));
});

const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });

/** Waits until a sheet has stopped sliding in; a click on its buttons mid-animation can miss. */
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

/** Picks an option from a Select, which opens as a sheet on phones. */
async function choose(page: Page, select: Locator, option: string) {
  await select.click();
  await settled(page.getByRole("listbox"));
  await page.getByRole("option", { name: option, exact: true }).click();
  await expect(page.getByRole("listbox")).toBeHidden();
}

/** The row's switch. Its label is the tap target on touch screens. */
const toggle = (page: Page, name: string) => page.locator("label").filter({ hasText: name });

/** A solid-colour PNG, small enough to upload in a test. */
function png(size: number, [r, g, b]: [number, number, number]): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (bytes: Buffer) => {
    let c = 0xffffffff;
    for (const byte of bytes) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: size }, () => [r, g, b]).flat())]);
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

test("every settings screen at every width", async ({ page, accounts }) => {
  const user = await accounts.create();
  await accounts.signIn(page, user);

  await page.goto("/settings");
  await expect(heading(page, "Account & Settings")).toBeVisible();
  for (const link of ["Login and security", "Notifications", "Appearance", "Jobs & Pay", "Recurring shifts", "Calendar sync", "Import from calendar", "Connect your AI", "Feedback", "Shift report"]) {
    await expect(page.getByRole("link", { name: link, exact: true })).toBeVisible();
  }
  // Administration is for admins only.
  await expect(page.getByRole("link", { name: "Admin", exact: true })).toHaveCount(0);
  await shot(page, "settings", "root");

  for (const [path, title, name] of [
    ["/settings/profile", "Account", "profile"],
    ["/settings/security", "Login and security", "security"],
    ["/settings/appearance", "Appearance", "appearance"],
    ["/settings/notifications", "Notifications", "notifications"],
    ["/settings/feedback", "Feedback", "feedback"],
    ["/settings/ai", "Connect your AI", "ai"],
  ] as const) {
    await page.goto(path);
    await expect(heading(page, title)).toBeVisible();
    if (name === "profile") await expect(page.getByText("Shared schedule time zone")).toBeVisible();
    if (name === "notifications") await expect(page.getByText("5 hours before")).toBeVisible();
    await shot(page, "settings", name);
  }
});

test("theme and startup tab are applied after a reload", async ({ page, accounts }) => {
  const user = await accounts.create();
  await accounts.signIn(page, user);
  await page.goto("/settings/appearance");
  await expect(heading(page, "Appearance")).toBeVisible();

  await page.getByRole("radio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByText("App will always appear in dark theme")).toBeVisible();

  await choose(page, page.getByRole("combobox", { name: "Default startup tab" }), "Schedule");
  await expect(page.getByRole("combobox", { name: "Default startup tab" })).toContainText("Schedule");

  await page.getByRole("radio", { name: "Black or white" }).click();
  await toggle(page, "Show clock buttons").click();
  // Saved on the account, not only remembered by this browser: drop the local copy before reloading.
  await expect(page.getByRole("switch", { name: "Show clock buttons" })).not.toBeChecked();
  await expect
    .poll(async () => {
      const row = (await accounts.seed(user, (convex) => convex.query(api.userSettings.mine, {}))) as Record<string, unknown> | null;
      return [row?.theme, row?.calendar_content_color_style, row?.show_dashboard_clock_buttons];
    })
    .toEqual(["dark", "monochrome", false]);
  await page.evaluate(() => localStorage.removeItem("tidex.theme"));

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("radio", { name: "Dark" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("radio", { name: "Black or white" })).toBeChecked();
  await expect(page.getByRole("switch", { name: "Show clock buttons" })).not.toBeChecked();

  await page.goto("/");
  await expect(heading(page, "Schedule")).toBeVisible();
  await expect(page).toHaveURL(/\/schedule$/);
});

test("a username can be set, changed, and not taken twice", async ({ page, accounts }) => {
  // Usernames are unique across the backend, and the same test runs at every width at once.
  const unique = (prefix: string) => `${prefix}${randomUUID().replaceAll("-", "")}`.slice(0, 15);
  const taken = unique("taken_");
  const other = await accounts.create();
  await accounts.seed(other, (convex) => convex.mutation(api.sharing.setMyUsername, { username: taken }));

  const user = await accounts.create();
  await accounts.signIn(page, user);
  await page.goto("/settings/profile");
  await expect(heading(page, "Account")).toBeVisible();

  const dialog = page.getByRole("dialog");
  const open = async () => {
    await page.getByRole("button", { name: /^Username/ }).click();
    await settled(dialog);
    return dialog.getByRole("textbox", { name: "Username" });
  };
  /**
   * Typing clears the error, and a phone sheet then shrinks to fit. A click while it moves scrolls the
   * sheet to reach Save, which the sheet takes for a swipe down, so it closes. A person taps once it stops.
   */
  const retype = async (value: string, error: Locator) => {
    await field.fill(value);
    await expect(error).toBeHidden();
    await settled(dialog);
  };

  // Typing keeps only lowercase letters, digits and underscores.
  let field = await open();
  await field.fill("Ada Test!");
  await expect(field).toHaveValue("adatest");

  await field.fill("ab");
  await dialog.getByRole("button", { name: "Save" }).click();
  const invalid = dialog.getByText("Username must be 3-20 characters");
  await expect(invalid).toBeVisible();

  await retype(taken, invalid);
  await dialog.getByRole("button", { name: "Save" }).click();
  const takenError = dialog.getByText("That username is already taken.");
  await expect(takenError).toBeVisible();
  await shot(page, "settings", "username-taken");

  const mine = unique("ada_");
  await retype(mine, takenError);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(`@${mine}`, { exact: true }).first()).toBeVisible();

  await page.reload();
  await expect(page.getByText(`@${mine}`, { exact: true }).first()).toBeVisible();
  const again = `${mine.slice(0, 15)}_two`;
  field = await open();
  await field.fill(again);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(`@${again}`, { exact: true }).first()).toBeVisible();
  await expect(page.getByText(`@${mine}`, { exact: true })).toHaveCount(0);
});

test("closing a sheet puts focus back on the row that opened it", async ({ page, accounts }) => {
  await accounts.signIn(page, await accounts.create());
  await page.goto("/settings/profile");
  await expect(heading(page, "Account")).toBeVisible();

  const row = page.getByRole("button", { name: /^Username/ });
  const dialog = page.getByRole("dialog");
  await expect(row).toBeEnabled();
  for (const close of [() => page.keyboard.press("Escape"), () => dialog.getByRole("button", { name: "Cancel" }).click()]) {
    await row.focus();
    await page.keyboard.press("Enter");
    await settled(dialog);
    await close();
    await expect(dialog).toBeHidden();
    await expect(row).toBeFocused();
  }
});

test("a profile picture can be uploaded and removed", async ({ page, accounts }) => {
  const user = await accounts.create();
  await accounts.signIn(page, user);
  await page.goto("/settings/profile");
  await expect(heading(page, "Account")).toBeVisible();
  const picture = page.locator("main img");
  await expect(picture).toHaveCount(0);

  await page.getByTestId("avatar-file").setInputFiles({ name: "avatar.png", mimeType: "image/png", buffer: png(64, [30, 120, 220]) });
  await settled(page.getByRole("dialog"));
  await expect(page.getByRole("dialog").getByText("Move and scale")).toBeVisible();
  await shot(page, "settings", "avatar-crop");
  await page.getByRole("button", { name: "Use Photo" }).click();

  await expect(picture.first()).toBeVisible();
  await expect(picture.first()).toHaveAttribute("src", /\/api\/storage\//);
  await expect(page.getByRole("dialog")).toBeHidden();
  // The picture is also the profile card on the Settings list.
  await page.goto("/settings");
  await expect(page.locator("main img").first()).toHaveAttribute("src", /\/api\/storage\//);

  await page.goto("/settings/profile");
  await page.getByRole("button", { name: "Profile picture" }).click();
  await settled(page.getByRole("dialog"));
  await page.getByRole("button", { name: "Remove image" }).click();
  await expect(picture).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Profile picture" })).toBeVisible();
});

test("reminder times can be added, changed and removed", async ({ page, accounts }) => {
  const user = await accounts.create();
  await accounts.signIn(page, user);
  await page.goto("/settings/notifications");
  await expect(heading(page, "Notifications")).toBeVisible();
  await expect(page.getByText("5 hours before")).toBeVisible();

  const dialog = page.getByRole("dialog");
  const pick = async (label: string, option: string) => {
    await settled(dialog);
    await choose(page, dialog.getByRole("combobox", { name: label }), option);
  };

  await page.getByRole("button", { name: "Add reminder" }).click();
  await pick("Hours", "0");
  await pick("Minutes", "45");
  await expect(dialog.getByText("45 minutes before shift")).toBeVisible();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("45 minutes before", { exact: true })).toBeVisible();

  // The longest reminder comes first.
  await expect(page.getByRole("button", { name: /before$/ }).first()).toContainText("5 hours before");

  await page.getByRole("button", { name: "5 hours before" }).click();
  await pick("Hours", "2");
  await pick("Minutes", "30");
  await expect(dialog.getByText("2 h 30 min before shift")).toBeVisible();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("2 h 30 m before", { exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByText("2 h 30 m before", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "45 minutes before" }).click();
  await settled(dialog);
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("45 minutes before", { exact: true })).toHaveCount(0);

  // Turning the last reminder off and on again asks for a time first.
  await page.getByRole("button", { name: "2 h 30 m before" }).click();
  await settled(dialog);
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("switch", { name: "Shift Reminders" })).not.toBeChecked();
  await toggle(page, "Shift Reminders").click();
  await expect(dialog.getByText("Add Time")).toBeVisible();
  await settled(dialog);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("switch", { name: "Shift Reminders" })).not.toBeChecked();

  await toggle(page, "Shared Shifts").click();
  // The switch shows the server's row, so it turns off once the write has landed.
  await expect(page.getByRole("switch", { name: "Shared Shifts" })).not.toBeChecked();
  await page.reload();
  await expect(page.getByRole("switch", { name: "Shared Shifts" })).not.toBeChecked();
  await expect(page.getByRole("switch", { name: "Shift Reminders" })).not.toBeChecked();
});

test("feedback is sent and listed", async ({ page, accounts }) => {
  const user = await accounts.create();
  await accounts.signIn(page, user);
  await page.goto("/settings/feedback");
  await expect(heading(page, "Feedback")).toBeVisible();

  const send = page.getByRole("button", { name: "Send Feedback" });
  await expect(send).toBeDisabled();
  const box = page.getByRole("textbox", { name: "Feedback" });
  await box.fill("😀".repeat(2001));
  await expect(page.getByText("2001 / 2000")).toBeVisible();
  await expect(send).toBeDisabled();

  const message = `The week view could show hours per day. ${Date.now()}`;
  await box.fill(`${message}\n\n  `);
  await expect(page.getByText(`${[...message].length + 4} / 2000`)).toBeVisible();
  await send.click();
  await expect(page.getByText("Thank you for your feedback!")).toBeVisible();

  await expect(page.getByRole("heading", { name: "Your Feedback" })).toBeVisible();
  await expect(page.getByText("Awaiting response")).toBeVisible();
  await page.getByRole("button", { name: /Submitted/ }).click();
  await expect(page.getByText(message)).toBeVisible();
  await shot(page, "settings", "feedback-sent");
  const [stored] = await accounts.seed(user, (convex) => convex.query(api.feedback.mine, {}) as Promise<{ message: string }[]>);
  expect(stored.message).toBe(message);

  await page.getByRole("button", { name: "Send more feedback" }).click();
  await expect(send).toBeDisabled();
});

test("deleting the account ends at the sign-in screen", async ({ page, accounts }) => {
  const user = await accounts.create();
  await accounts.signIn(page, user);
  await page.goto("/settings/profile");
  await expect(heading(page, "Account")).toBeVisible();

  await page.getByRole("button", { name: "Delete Account" }).click();
  const dialog = page.getByRole("dialog");
  await settled(dialog);
  await expect(dialog.getByText("Type DELETE to confirm")).toBeVisible();
  const confirmButton = dialog.getByRole("button", { name: "Delete Account" });
  await expect(confirmButton).toBeDisabled();
  await dialog.getByRole("textbox").fill("delete");
  await expect(confirmButton).toBeDisabled();
  await dialog.getByRole("textbox").fill("DELETE");
  await shot(page, "settings", "delete-account");
  await confirmButton.click();

  await expect(heading(page, "Log in")).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in$/);
  const gone = await accounts.seed(user, async () => null).then(
    () => false,
    () => true,
  );
  expect(gone).toBe(true);
});

test("logging out lives on the Profile screen, and a new password is confirmed", { tag: "@clerk" }, async ({ page, accounts }) => {
  const user = await accounts.create();
  await accounts.signIn(page, user);

  await page.goto("/settings");
  await expect(heading(page, "Account & Settings")).toBeVisible();
  await expect(page.getByRole("button", { name: "Log out", exact: true })).toHaveCount(0);

  await page.goto("/settings/profile");
  await expect(heading(page, "Account")).toBeVisible();
  await expect(page.getByText("Sessions", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Log out", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Log out everywhere", exact: true })).toBeVisible();
  await shot(page, "settings", "profile-sessions");

  await page.goto("/settings/security");
  await page.getByRole("button", { name: /^Password/ }).click();
  const dialog = page.getByRole("dialog");
  await settled(dialog);
  await dialog.getByLabel("Current password").fill(user.password);
  await dialog.getByLabel("New password", { exact: true }).fill("tidex-e2e-Nytt-passord-43");
  await dialog.getByLabel("Confirm password").fill("tidex-e2e-Nytt-passord-43");
  await dialog.getByRole("button", { name: "Update password" }).click();
  await expect(page.getByText("Your password is set").first()).toBeVisible();
  await expect(dialog).toBeHidden();
});
