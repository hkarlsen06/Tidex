import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Download, type Page } from "@playwright/test";
import type { ConvexHttpClient } from "convex/browser";
import { computeShiftsInRange, isNorwegianPublicHolidayDate, partitionConflicts, type PayrollInput } from "../../backend/convex/lib/shared/payroll";
import { api, shot, type TestUser, test } from "./fixtures";
import { pdfPages } from "./pdf-text";

const PAYROLL = "2026-11";
const ZONE = "Europe/Oslo";
const SCREENSHOTS = fileURLToPath(new URL("./screenshots/data", import.meta.url));

test.use({ timezoneId: ZONE });

const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
const pad = (n: number) => String(n).padStart(2, "0");

/** The month before this one, the screen's default period. */
function lastMonth() {
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const year = first.getFullYear();
  const month = first.getMonth() + 1;
  const days = new Date(year, month, 0).getDate();
  return { year, month, from: `${year}-${pad(month)}-01`, to: `${year}-${pad(month)}-${pad(days)}`, date: (day: number) => `${year}-${pad(month)}-${pad(day)}` };
}

/** The first day of `month` that falls on `weekday` (0 = Sunday). */
function firstWeekday(year: number, month: number, weekday: number) {
  const first = new Date(year, month - 1, 1).getDay();
  return 1 + ((weekday - first + 7) % 7);
}

type Seeded = { jobA: string; jobB: string; month: ReturnType<typeof lastMonth> };

const JOB_A = "Ærø Bakeri Ås";
const JOB_B = "Kafé Øst";

/**
 * Two jobs (so the PDF shows its job column), a wage each, and last month's shifts: a plain
 * weekday, an overlapping pair, a Friday night shift that ends after midnight, and a Saturday.
 * One shift also sits in the month before, for the period tests.
 */
async function seedMonth(accounts: { seed: <T>(user: TestUser, run: (convex: ConvexHttpClient, id: string) => Promise<T>) => Promise<T> }, user: TestUser): Promise<Seeded> {
  const month = lastMonth();
  const monday = firstWeekday(month.year, month.month, 1);
  const tuesday = firstWeekday(month.year, month.month, 2);
  const friday = firstWeekday(month.year, month.month, 5);
  const saturday = firstWeekday(month.year, month.month, 6);
  const earlier = new Date(month.year, month.month - 2, 10);
  const earlierDate = `${earlier.getFullYear()}-${pad(earlier.getMonth() + 1)}-${pad(earlier.getDate())}`;

  return await accounts.seed(user, async (convex, userId) => {
    const write = { expected_user_id: userId, payroll_revision: PAYROLL };
    const [jobA, jobB] = [randomUUID(), randomUUID()];
    for (const [id, name, isDefault, wage] of [[jobA, JOB_A, true, 200], [jobB, JOB_B, false, 180]] as const) {
      await convex.mutation(api.jobs.insert, { row: { id, name, is_default: isDefault }, ...write });
      await convex.mutation(api.wageSnapshots.insert, { row: { id: randomUUID(), job_id: id, hourly_wage: wage, supplements: { rules: [] }, overtime: {} }, ...write });
    }
    const shifts: [string, string, string, string][] = [
      [jobA, month.date(monday), "08:00", "16:00"],
      [jobA, month.date(tuesday), "09:00", "13:00"],
      [jobB, month.date(tuesday), "11:00", "15:00"],
      [jobB, month.date(friday), "22:00", "06:00"],
      [jobA, month.date(saturday), "10:00", "18:00"],
      [jobA, earlierDate, "08:00", "12:00"],
    ];
    for (const [job, date, start, end] of shifts) {
      await convex.mutation(api.userShifts.insert, { row: { id: randomUUID(), job_id: job, shift_date: date, start_time: start, end_time: end }, ...write });
    }
    return { jobA, jobB, month };
  });
}

/** What the pay engine says the user earned from `from` to `to`, conflict losers left out. */
async function engineShifts(accounts: Parameters<typeof seedMonth>[0], user: TestUser, from: string, to: string) {
  return await accounts.seed(user, async (convex) => {
    const args = { payroll_revision: PAYROLL };
    const input = {
      settings: await convex.query(api.userSettings.mine, {}),
      jobs: await convex.query(api.jobs.list, args),
      snapshots: await convex.query(api.wageSnapshots.list, args),
      shifts: await convex.query(api.userShifts.list, args),
      recurring: await convex.query(api.recurringShifts.list, args),
    } as PayrollInput;
    const all = computeShiftsInRange(input, from, to, ZONE);
    const jobNames = new Map(input.jobs.map((job) => [job.id, job.name]));
    return { all: all.length, included: partitionConflicts(all).includedShifts, jobNames };
  });
}

/** Makes the file, then takes it from the Share row, which downloads where the browser has no share sheet. Nothing is saved before that, as on iOS. */
async function exportAs(page: Page, name: RegExp): Promise<{ download: Download; bytes: Buffer }> {
  await page.getByRole("button", { name }).click();
  const share = page.getByRole("button", { name: /^(Share|Del)\b/ });
  await expect(share).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(navigator, "canShare", { value: undefined, configurable: true });
  });
  const pending = page.waitForEvent("download");
  await share.click();
  const download = await pending;
  const path = await download.path();
  return { download, bytes: readFileSync(path) };
}

/** The first PDF page as a PNG, where macOS has `sips`; a review aid, not an assertion. */
function renderFirstPage(pdf: Buffer, name: string) {
  if (process.platform !== "darwin") return;
  const out = `${SCREENSHOTS}/${name}.png`;
  const source = `${SCREENSHOTS}/${name}.pdf`;
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(source, pdf);
  try {
    execFileSync("sips", ["-s", "format", "png", source, "--out", out], { stdio: "ignore" });
  } catch {
    /* no renderer, no picture */
  }
}

const monthName = (year: number, month: number, locale = "en-US", style: "long" | "short" = "long") =>
  new Intl.DateTimeFormat(locale, { year: style === "long" ? "numeric" : undefined, month: style, timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1)));
const money = (value: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 0, roundingMode: "halfEven" }).format(value);

test("shift report screen: periods, export rows and the empty share section", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedMonth(accounts, user);
  await accounts.signIn(page, user);
  await page.goto("/settings/data");

  await expect(heading(page, "Shift report")).toBeVisible();
  const now = new Date();
  const previous = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const longMonth = (date: Date) => new Intl.DateTimeFormat("en-US", { month: "long" }).format(date);
  const radios = [longMonth(previous), longMonth(now), String(now.getFullYear() - 1), String(now.getFullYear()), "Custom period"];
  for (const name of radios) await expect(page.getByRole("radio", { name, exact: true })).toBeVisible();
  await expect(page.getByRole("radio", { name: radios[0], exact: true })).toBeChecked();
  await expect(page.getByRole("button", { name: /Export to PDF/ })).toBeEnabled();
  await expect(page.getByRole("button", { name: /Export to CSV/ })).toBeEnabled();
  await expect(page.getByText("Your export is ready")).toHaveCount(0);

  await page.getByRole("radio", { name: "Custom period" }).click();
  await expect(page.getByRole("group", { name: "From" })).toBeVisible();
  await expect(page.getByRole("group", { name: "To" })).toBeVisible();
  await shot(page, "data", "before-export");
  await page.getByRole("radio", { name: radios[0], exact: true }).click();
  await shot(page, "data", "before-export-month");
});

test("CSV export of a month matches the engine's rows and totals", async ({ page, accounts }) => {
  const user = await accounts.create();
  const { month } = await seedMonth(accounts, user);
  await accounts.signIn(page, user);
  await page.goto("/settings/data");

  const { download, bytes } = await exportAs(page, /Export to CSV/);
  await expect(page.getByText("Your export is ready")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Share/ })).toContainText(download.suggestedFilename());
  await shot(page, "data", "after-csv");

  // ada-testesen_nov-2026.csv: the name, the month, the year.
  expect(download.suggestedFilename()).toBe(`ada-testesen_${monthName(month.year, month.month, "en-US", "short").toLowerCase()}-${month.year}.csv`);

  const csv = bytes.toString("utf8");
  expect(csv.endsWith("\n")).toBe(true);
  expect(csv).not.toContain("\r");
  const lines = csv.trimEnd().split("\n");
  expect(lines[0]).toBe("Date;Day;Job;Start;End;Hours;Base Pay;Suppl.;Total;Currency");

  const { all, included, jobNames } = await engineShifts(accounts, user, month.from, month.to);
  // The overlapping pair counts once; the engine drops the one that pays less.
  expect(included.length).toBe(all - 1);
  const rows = lines.slice(1, -1).map((line) => line.split(";"));
  expect(rows).toHaveLength(included.length);

  included.forEach((priced, index) => {
    const [date, day, job, start, end, hours, base, supplement, total, currency] = rows[index];
    const [y, m, d] = priced.shift.shift_date.split("-");
    expect(date).toBe(`${Number(m)}/${Number(d)}/${y}`);
    expect(day).toBe(new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(new Date(`${priced.shift.shift_date}T00:00:00Z`)));
    expect(job).toBe(jobNames.get(priced.shift.job_id!) ?? "");
    expect([start, end]).toEqual([priced.shift.start_time, priced.shift.end_time]);
    expect(hours).toBe(priced.computed.paidHours.toFixed(2));
    expect(base).toBe(priced.computed.basePay.toFixed(2));
    expect(supplement).toBe(priced.computed.supplementPay.toFixed(2));
    expect(total).toBe(priced.computed.gross.toFixed(2));
    expect(currency).toBe("kr");
  });

  // The night shift keeps its start date and ends before it starts on the clock.
  const night = rows.find((row) => row[3] === "22:00");
  expect(night?.[4]).toBe("06:00");
  expect(night?.[2]).toBe(JOB_B);
  expect(rows.map((row) => row[2])).toContain(JOB_A);

  // The last row sums the rows above it, which are all in one currency.
  const totals = lines.at(-1)!.split(";");
  expect(totals.slice(0, 5)).toEqual(["Total", "", "", "", ""]);
  const sum = (column: number) => rows.reduce((acc, row) => acc + Number(row[column]), 0).toFixed(2);
  expect(totals.slice(5)).toEqual([sum(5), sum(6), sum(7), sum(8), "kr"]);
  const engineTotal = included.reduce((acc, priced) => acc + priced.computed.gross, 0);
  expect(totals[8]).toBe(engineTotal.toFixed(2));
});

test("PDF export of a month is an A4 PDF with the job names, totals and Norwegian letters", async ({ page, accounts }) => {
  const user = await accounts.create();
  const { month } = await seedMonth(accounts, user);
  await accounts.signIn(page, user);
  await page.goto("/settings/data");

  const { download, bytes } = await exportAs(page, /Export to PDF/);
  await expect(page.getByText("Your export is ready")).toBeVisible();
  await shot(page, "data", "after-pdf");
  expect(download.suggestedFilename()).toBe(`ada-testesen_${monthName(month.year, month.month, "en-US", "short").toLowerCase()}-${month.year}.pdf`);

  expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  expect(bytes.toString("latin1")).toMatch(/\/MediaBox \[0 0 595\.2\d* 841\.8\d*\]/);
  renderFirstPage(bytes, "pdf-page-1");

  const pages = pdfPages(bytes);
  expect(pages).toHaveLength(1);
  const text = pages[0];
  const { included } = await engineShifts(accounts, user, month.from, month.to);
  const gross = included.reduce((acc, priced) => acc + priced.computed.gross, 0);
  const hours = included.reduce((acc, priced) => acc + priced.computed.paidHours, 0);

  // Both job names show in the job column, with their æ, ø and å.
  expect(text).toContain(JOB_A);
  expect(text).toContain(JOB_B);
  // The header: name, period and the totals strip.
  expect(text).toContain("Shift & Wage Report");
  expect(text).toContain("Ada Testesen");
  expect(text).toContain(monthName(month.year, month.month));
  expect(text).toContain("TOTAL PAY");
  expect(text).toContain(`${money(gross)} kr`);
  expect(text).toContain(String(included.length));
  expect(text).toContain(new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(hours));
  // The table and its final row.
  expect(text).toEqual(expect.arrayContaining(["DATE", "START–END", "JOB", "HOURS", "BASE", "SUPPL.", "TOTAL"]));
  expect(text).toContain("22:00–06:00");
  expect(text.filter((s) => s === money(gross))).toHaveLength(2);
  expect(text.at(-5)).toBe("Total");
  // Shifts per kind of day, by the engine's holiday calendar.
  const counts = [0, 0, 0];
  for (const priced of included) {
    const date = priced.shift.shift_date;
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    counts[isNorwegianPublicHolidayDate(date) || weekday === 0 ? 2 : weekday === 6 ? 1 : 0] += 1;
  }
  expect(text).toContain(`Weekdays: ${counts[0]}   ·   Saturdays: ${counts[1]}   ·   Sundays/holidays: ${counts[2]}`);
  // Footer and page number.
  expect(text[text.indexOf("tidex.no") + 1]).toBe("1");
});

test("a month through the link preselects its period, and only its shifts are exported", async ({ page, accounts }) => {
  const user = await accounts.create();
  const { month } = await seedMonth(accounts, user);
  await accounts.signIn(page, user);

  // Two months back is no preset, so the link opens Custom with both ends filled.
  const earlier = new Date(month.year, month.month - 2, 1);
  const from = `${earlier.getFullYear()}-${pad(earlier.getMonth() + 1)}-01`;
  const to = `${earlier.getFullYear()}-${pad(earlier.getMonth() + 1)}-${pad(new Date(earlier.getFullYear(), earlier.getMonth() + 1, 0).getDate())}`;
  await page.goto(`/settings/data?from=${from}&to=${to}`);
  await expect(page.getByRole("radio", { name: "Custom period" })).toBeChecked();
  // The segments follow the locale's order: month, day, year.
  const [fy, fm, fd] = from.split("-");
  const [ty, tm, td] = to.split("-");
  const segments = (name: string) =>
    page.getByRole("group", { name }).getByRole("spinbutton").evaluateAll((els) => els.map((el) => el.getAttribute("aria-valuetext") ?? el.getAttribute("aria-valuenow")));
  await expect.poll(() => segments("From")).toEqual([fm, fd, fy]);
  await expect.poll(() => segments("To")).toEqual([tm, td, ty]);
  await shot(page, "data", "preselected-custom");

  const earlierExport = await exportAs(page, /Export to CSV/);
  const earlierLines = earlierExport.bytes.toString("utf8").trimEnd().split("\n");
  expect(earlierLines).toHaveLength(3);
  expect(earlierLines[1]).toContain(";08:00;12:00;");
  expect(earlierLines[2].startsWith("Total;;;;;")).toBe(true);
  const [y, m] = from.split("-");
  expect(earlierExport.download.suggestedFilename()).toBe(`ada-testesen_${monthName(Number(y), Number(m), "en-US", "short").toLowerCase()}-${y}.csv`);

  // The month the screen opens on by default, given as a link, is the Last month preset.
  await page.goto(`/settings/data?from=${month.from}&to=${month.to}`);
  await expect(page.getByRole("radio", { name: new Intl.DateTimeFormat("en-US", { month: "long" }).format(new Date(month.year, month.month - 1, 1)), exact: true })).toBeChecked();

  // A link with nonsense dates falls back to the default period.
  await page.goto("/settings/data?from=2026-13-01&to=nope");
  await expect(page.getByRole("radio", { name: new Intl.DateTimeFormat("en-US", { month: "long" }).format(new Date(month.year, month.month - 1, 1)), exact: true })).toBeChecked();
});

test("the Share row uses the share sheet where the browser has one, else downloads", async ({ page, accounts }) => {
  const user = await accounts.create();
  await seedMonth(accounts, user);
  await accounts.signIn(page, user);
  await page.goto("/settings/data");
  await exportAs(page, /Export to CSV/);

  // Without Web Share the row downloads the file again.
  await page.evaluate(() => {
    Object.defineProperty(navigator, "canShare", { value: undefined, configurable: true });
  });
  const again = page.waitForEvent("download");
  await page.getByRole("button", { name: /^Share/ }).click();
  expect((await again).suggestedFilename()).toMatch(/\.csv$/);

  // With it the row hands over the file itself.
  await page.evaluate(() => {
    const shared: { name: string; type: string; text: string }[] = [];
    (window as unknown as { shared: typeof shared }).shared = shared;
    Object.defineProperty(navigator, "canShare", { value: () => true, configurable: true });
    Object.defineProperty(navigator, "share", {
      value: async (data: ShareData) => {
        const file = data.files![0];
        shared.push({ name: file.name, type: file.type, text: await file.text() });
      },
      configurable: true,
    });
  });
  await page.getByRole("button", { name: /^Share/ }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { shared: unknown[] }).shared.length)).toBe(1);
  const shared = await page.evaluate(() => (window as unknown as { shared: { name: string; type: string; text: string }[] }).shared[0]);
  expect(shared.name).toMatch(/\.csv$/);
  expect(shared.type).toMatch(/^text\/csv/);
  expect(shared.text.startsWith("Date;Day;Job;")).toBe(true);
});

test.describe("in Norwegian", () => {
  test.use({ locale: "nb-NO" });

  test("the CSV headers, dates and the PDF labels follow the language", async ({ page, accounts }) => {
    const user = await accounts.create();
    const { month } = await seedMonth(accounts, user);
    await accounts.signIn(page, user);
    await page.goto("/settings/data");
    await expect(heading(page, "Vaktrapport")).toBeVisible();
    await shot(page, "data", "norwegian");

    const csv = (await exportAs(page, /Eksporter til CSV/)).bytes.toString("utf8").trimEnd().split("\n");
    expect(csv[0]).toBe("Dato;Dag;Jobb;Start;Slutt;Timer;Grunnlønn;Tillegg;Total;Valuta");
    const [y, m, d] = [month.year, month.month, firstWeekday(month.year, month.month, 1)];
    expect(csv[1].startsWith(`${d}.${m}.${y};man.;`)).toBe(true);
    expect(csv.at(-1)!.startsWith("Sum;;;;;")).toBe(true);

    const pdf = (await exportAs(page, /Eksporter til PDF/)).bytes;
    renderFirstPage(pdf, "pdf-page-1-nb");
    const text = pdfPages(pdf)[0];
    expect(text).toContain("Vakt- og lønnsrapport");
    expect(text).toContain("TOTAL LØNN");
    expect(text).toContain("GRUNNLØNN");
    expect(text).toContain(JOB_A);
    expect(text).toContain(monthName(month.year, month.month, "nb-NO"));
  });
});
