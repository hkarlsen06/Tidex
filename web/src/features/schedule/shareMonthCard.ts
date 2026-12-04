import { currentLocale, textDirection } from "@/i18n";
import type { GridDay } from "@/features/shifts/dates";
import { formatClock } from "@/features/shifts/format";
import { formatMoney } from "@/ui";
import { palette } from "./details/shareCard";
import type { HeaderTotals } from "./headerTotals";
import type { DaySummary } from "./model";

// ShareableCalendarView.swift drawn on a canvas: the calendar in hours mode at the iOS card's
// 402 pt width and three-times scale, with the month's pay or grey bars where it is hidden.
// Colours come from the live theme tokens.

const WIDTH = 402;
const SCALE = 3;
const PAD = 24;
const GAP = 12;
const CELL_HEIGHT = 56;
const CELL_GAP = 2;
const HEADER = 40;
const WEEKDAYS = 20;
const FOOTER = 16;

export type MonthCardInput = {
  year: number;
  month: number;
  days: readonly GridDay[];
  summaries: ReadonlyMap<string, DaySummary>;
  today: string;
  totals: Pick<HeaderTotals, "currency" | "primary" | "secondary"> | null;
};

/** Renders the month as a PNG. Without earnings the pay is replaced by bars. */
export async function renderMonthCard(input: MonthCardInput, includeEarnings: boolean): Promise<Blob> {
  const colors = palette();
  const rtl = textDirection() === "rtl";
  const family = getComputedStyle(document.body).fontFamily || "system-ui, sans-serif";
  const font = (size: number, weight: number) => `${weight} ${size}px ${family}`;
  await document.fonts?.ready;

  const weeks = input.days.length / 7;
  const gridHeight = weeks * CELL_HEIGHT + (weeks - 1) * CELL_GAP;
  const height = PAD * 2 + HEADER + WEEKDAYS + gridHeight + FOOTER + GAP * 3;

  const canvas = document.createElement("canvas");
  canvas.width = WIDTH * SCALE;
  canvas.height = height * SCALE;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(SCALE, SCALE);
  ctx.direction = rtl ? "rtl" : "ltr";
  const start = rtl ? "right" : "left";
  const end = rtl ? "left" : "right";
  const inner = WIDTH - PAD * 2;
  const edgeStart = rtl ? WIDTH - PAD : PAD;
  const edgeEnd = rtl ? PAD : WIDTH - PAD;

  const text = (value: string, x: number, y: number, size: number, weight: number, color: string, align: CanvasTextAlign) => {
    ctx.font = font(size, weight);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillText(value, x, y);
  };

  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, WIDTH, height);

  let y = PAD;
  const monthName = new Intl.DateTimeFormat(currentLocale(), { month: "long", timeZone: "UTC" }).format(Date.UTC(input.year, input.month - 1, 1));
  ctx.font = font(22, 600);
  const nameWidth = ctx.measureText(monthName).width;
  text(monthName, edgeStart, y + HEADER / 2, 22, 600, colors.text, start);
  text(String(input.year), edgeStart + (rtl ? -(nameWidth + 4) : nameWidth + 4), y + HEADER / 2 + 2, 17, 400, colors.text3, start);

  const { totals } = input;
  if (includeEarnings) {
    const primary = totals?.primary ?? null;
    text(primary === null ? "—" : formatMoney(primary, totals!.currency), edgeEnd, y + (totals?.secondary ? 13 : HEADER / 2), 17, 600, colors.text, end);
    if (totals?.secondary) text(formatMoney(totals.secondary, totals.currency), edgeEnd, y + 31, 13, 400, colors.text3, end);
  } else {
    const bar = (width: number, barHeight: number, top: number, alpha: number) => {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = colors.text3;
      ctx.beginPath();
      ctx.roundRect(rtl ? edgeEnd : edgeEnd - width, top, width, barHeight, 4);
      ctx.fill();
      ctx.globalAlpha = 1;
    };
    const tax = (totals?.secondary ?? null) !== null;
    bar(72, 17, y + (tax ? 4 : 11), 0.3);
    if (tax) bar(56, 13, y + 25, 0.2);
  }
  y += HEADER + GAP;

  const cellWidth = inner / 7;
  const column = (index: number) => (rtl ? WIDTH - PAD - (index + 1) * cellWidth : PAD + index * cellWidth);
  const names = new Intl.DateTimeFormat(currentLocale(), { weekday: "short", timeZone: "UTC" });
  for (let i = 0; i < 7; i += 1) text(names.format(Date.UTC(2024, 0, 1 + i)), column(i) + cellWidth / 2, y + WEEKDAYS / 2, 12, 500, colors.text3, "center");
  y += WEEKDAYS + GAP;

  input.days.forEach(({ date, inMonth }, index) => {
    if (!inMonth) return;
    const x = column(index % 7);
    const top = y + Math.floor(index / 7) * (CELL_HEIGHT + CELL_GAP);
    const centre = x + cellWidth / 2;
    const isToday = date === input.today;
    if (isToday) {
      ctx.fillStyle = colors.brand;
      ctx.globalAlpha = 0.1;
      ctx.beginPath();
      ctx.roundRect(x, top, cellWidth, CELL_HEIGHT, 8);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = colors.brand;
      ctx.beginPath();
      ctx.arc(centre, top + 16, 12, 0, Math.PI * 2);
      ctx.fill();
    }
    text(String(Number(date.slice(8))), centre, top + 16, 15, isToday ? 600 : 400, isToday ? colors.onBrand : colors.text, "center");
    const summary = input.summaries.get(date);
    if (!summary || summary.shiftCount === 0 || !summary.opens || !summary.closes) return;
    text(formatClock(summary.opens), centre, top + 36, 10, 400, colors.text, "center");
    text(formatClock(summary.closes) + (summary.closesNextDay ? "+1" : ""), centre, top + 48, 10, 400, colors.text2, "center");
  });
  y += gridHeight + GAP;

  text("Tidex", WIDTH / 2, y + FOOTER / 2, 12, 400, colors.text3, "center");

  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("render"))), "image/png"));
}
