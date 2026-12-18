import type { PricedShift } from "@payroll";
import { currentLocale, t, textDirection } from "@/i18n";
import { formatMoney } from "@/ui";
import { formatDate } from "@/features/shifts/dates";
import { formatTimeRange } from "@/features/shifts/format";
import { isWageAddition, segmentClock, shiftBreakdown } from "./breakdown";

// ShareableShiftCard.swift drawn on a canvas: the iOS card is rendered by SwiftUI's ImageRenderer,
// which has no browser counterpart, so the same rows are laid out by hand at the same 360 pt width
// and three-times scale. Colours come from the live theme tokens.

const WIDTH = 360;
const SCALE = 3;
const PAD = 24;
const GAP = 24;
const CARD_PAD = 16;
const RADIUS = 20;
const INNER = WIDTH - PAD * 2;

export type Palette = Record<"background" | "surface" | "text" | "text2" | "text3" | "link" | "danger" | "separator" | "brand" | "onBrand", string>;

export function palette(): Palette {
  const style = getComputedStyle(document.documentElement);
  const token = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return {
    background: token("--tx-background", "#f5f5f3"),
    surface: token("--tx-surface", "#ffffff"),
    text: token("--tx-text", "#22262d"),
    text2: token("--tx-text-2", "#515861"),
    text3: token("--tx-text-3", "#626973"),
    link: token("--tx-link", "#1d4ed8"),
    danger: token("--tx-danger", "#b42d2e"),
    separator: token("--tx-separator", "rgba(34,38,45,0.1)"),
    brand: token("--tx-brand", "#2563eb"),
    onBrand: token("--tx-on-brand", "#ffffff"),
  };
}

type Row =
  | { kind: "pair"; label: string; value: string; highlight?: boolean; danger?: boolean }
  | { kind: "tile"; range: string; detail: string; label: string; amount: string }
  | { kind: "rule" };

const ROW_HEIGHT = { pair: 30, highlight: 36, tile: 56, rule: 17 } as const;
const TILE_GAP = 8;

function earningsRows(priced: PricedShift, currency: string): Row[] {
  const breakdown = shiftBreakdown(priced);
  const money = (amount: number) => formatMoney(amount, currency, { decimals: true });
  const hours = new Intl.NumberFormat(currentLocale(), { maximumFractionDigits: 2 });
  const rows: Row[] = [];
  const segments = [
    ...breakdown.supplement.segments.map((segment) => ({
      segment,
      label: isWageAddition(segment) ? t("shifts.wageAddition") : t("shifts.supplementLabel"),
    })),
    ...breakdown.overtime.segments.map((segment) => ({ segment, label: t("shifts.overtimeLabel") })),
  ];
  const hasSupplements = segments.length > 0;
  if (hasSupplements) {
    rows.push({ kind: "pair", label: t("shifts.basePay"), value: money(breakdown.base) }, { kind: "rule" });
    rows.push({
      kind: "pair",
      label: breakdown.overtime.segments.length > 0 ? t("shifts.supplementsAndOvertime") : t("shifts.totalSupplement"),
      value: money(breakdown.supplement.amount + breakdown.overtime.amount),
    });
    for (const { segment, label } of segments) {
      rows.push({
        kind: "tile",
        range: isWageAddition(segment) ? "" : `${segmentClock(segment.fromMin)} – ${segmentClock(segment.toMin)}`,
        detail: `${hours.format(segment.hours)} × ${money(segment.rate)}`,
        label,
        amount: money(segment.hours * segment.rate),
      });
    }
    rows.push({ kind: "rule" });
  }
  const gross = breakdown.tax ? breakdown.tax.gross : breakdown.headline.amount;
  rows.push({ kind: "pair", label: t("shifts.grossPay"), value: money(gross), highlight: !breakdown.tax && !hasSupplements });
  if (breakdown.tax) {
    rows.push(
      { kind: "rule" },
      { kind: "pair", label: t("shifts.taxDeduction"), value: `−${money(breakdown.tax.amount)}`, danger: true },
      { kind: "rule" },
      { kind: "pair", label: t("shifts.netPay"), value: money(breakdown.headline.amount), highlight: true },
    );
  }
  return rows;
}

const rowsHeight = (rows: readonly Row[]) =>
  rows.reduce((sum, row) => sum + (row.kind === "pair" ? (row.highlight ? ROW_HEIGHT.highlight : ROW_HEIGHT.pair) : row.kind === "tile" ? ROW_HEIGHT.tile + TILE_GAP : ROW_HEIGHT.rule), 0);

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Renders the shift's card as a PNG. Without earnings only the date and time show. */
export async function renderShiftCard(priced: PricedShift, currency: string, includeEarnings: boolean): Promise<Blob> {
  const colors = palette();
  const rtl = textDirection() === "rtl";
  const family = getComputedStyle(document.body).fontFamily || "system-ui, sans-serif";
  const font = (size: number, weight: number) => `${weight} ${size}px ${family}`;
  await document.fonts?.ready;

  const row = priced.shift;
  const date = formatDate(row.shift_date, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const timeRange = formatTimeRange(row.start_time, row.end_time);
  const duration = `${new Intl.NumberFormat(currentLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(priced.computed.paidHours)} ${t("common.hours")}`;
  const earnings = includeEarnings ? earningsRows(priced, currency) : [];

  const sectionHeader = 24;
  const timeCard = CARD_PAD * 2 + 40;
  const earningsCard = CARD_PAD * 2 + rowsHeight(earnings) - (earnings.at(-1)?.kind === "tile" ? TILE_GAP : 0);
  const titleHeight = 40;
  const footer = 16;
  const sections = [titleHeight, sectionHeader + 16 + timeCard, ...(includeEarnings ? [sectionHeader + 16 + earningsCard] : []), footer];
  const height = PAD * 2 + sections.reduce((a, b) => a + b, 0) + GAP * (sections.length - 1);

  const canvas = document.createElement("canvas");
  canvas.width = WIDTH * SCALE;
  canvas.height = height * SCALE;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(SCALE, SCALE);
  ctx.direction = rtl ? "rtl" : "ltr";
  const start = rtl ? "right" : "left";
  const end = rtl ? "left" : "right";
  const edge = (side: "start" | "end", x0: number, x1: number) => ((side === "start") !== rtl ? x0 : x1);

  const text = (value: string, x: number, y: number, size: number, weight: number, color: string, align: CanvasTextAlign) => {
    ctx.font = font(size, weight);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillText(value, x, y);
  };

  roundRect(ctx, 0, 0, WIDTH, height, RADIUS);
  ctx.fillStyle = colors.background;
  ctx.fill();
  ctx.clip();

  let y = PAD;
  // Title: shrinks until the date fits on one line.
  let titleSize = 22;
  ctx.font = font(titleSize, 700);
  while (ctx.measureText(date).width > INNER && titleSize > 14) ctx.font = font(--titleSize, 700);
  text(date, WIDTH / 2, y + titleHeight / 2, titleSize, 700, colors.text, "center");
  y += titleHeight + GAP;

  const header = (label: string, icon: "clock" | "card") => {
    const iconX = edge("start", PAD + 8, WIDTH - PAD - 8);
    ctx.strokeStyle = colors.link;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    if (icon === "clock") {
      ctx.arc(iconX, y + 12, 7, 0, Math.PI * 2);
      ctx.moveTo(iconX, y + 8);
      ctx.lineTo(iconX, y + 12);
      ctx.lineTo(iconX + 3, y + 14);
    } else {
      ctx.roundRect(iconX - 8, y + 6, 16, 12, 2);
      ctx.moveTo(iconX - 8, y + 10);
      ctx.lineTo(iconX + 8, y + 10);
    }
    ctx.stroke();
    text(label, edge("start", PAD + 24, WIDTH - PAD - 24), y + 12, 14, 600, colors.text2, start);
    y += sectionHeader + 16;
  };

  const card = (h: number) => {
    roundRect(ctx, PAD, y, INNER, h, 16);
    ctx.fillStyle = colors.surface;
    ctx.fill();
  };
  const left = edge("start", PAD + CARD_PAD, WIDTH - PAD - CARD_PAD);
  const right = edge("end", PAD + CARD_PAD, WIDTH - PAD - CARD_PAD);

  header(t("shifts.timeSection"), "clock");
  card(timeCard);
  text(t("shifts.timeRange"), left, y + CARD_PAD + 8, 12, 400, colors.text3, start);
  // The clock times stay left to right, as the iOS card pins them.
  ctx.direction = "ltr";
  text(timeRange, left, y + CARD_PAD + 28, 16, 500, colors.text, start);
  ctx.direction = rtl ? "rtl" : "ltr";
  text(t("shifts.duration"), right, y + CARD_PAD + 8, 12, 400, colors.text3, end);
  text(duration, right, y + CARD_PAD + 28, 16, 500, colors.text, end);
  y += timeCard + GAP;

  if (includeEarnings) {
    header(t("shifts.earningsSection"), "card");
    card(earningsCard);
    let rowY = y + CARD_PAD;
    for (const item of earnings) {
      if (item.kind === "rule") {
        ctx.fillStyle = colors.separator;
        ctx.fillRect(left < right ? left : right, rowY + 8, INNER - CARD_PAD * 2, 1);
        rowY += ROW_HEIGHT.rule;
      } else if (item.kind === "pair") {
        const h = item.highlight ? ROW_HEIGHT.highlight : ROW_HEIGHT.pair;
        text(item.label, left, rowY + h / 2, item.highlight ? 16 : 15, item.highlight ? 600 : 400, item.highlight ? colors.text : colors.text2, start);
        text(item.value, right, rowY + h / 2, item.highlight ? 20 : 15, item.highlight ? 600 : 500, item.danger ? colors.danger : colors.text, end);
        rowY += h;
      } else {
        roundRect(ctx, left < right ? left : right, rowY, INNER - CARD_PAD * 2, ROW_HEIGHT.tile, 12);
        ctx.fillStyle = colors.background;
        ctx.globalAlpha = 0.6;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.direction = "ltr";
        text(item.range, left + (rtl ? -8 : 8), rowY + 16, 13, 400, colors.text, start);
        ctx.direction = rtl ? "rtl" : "ltr";
        text(item.detail, right + (rtl ? 8 : -8), rowY + 16, 13, 400, colors.text2, end);
        text(item.label, left + (rtl ? -8 : 8), rowY + 38, 14, 600, colors.text, start);
        text(item.amount, right + (rtl ? 8 : -8), rowY + 38, 14, 600, colors.text, end);
        rowY += ROW_HEIGHT.tile + TILE_GAP;
      }
    }
    y += earningsCard + GAP;
  }

  text("Tidex", WIDTH / 2, y + footer / 2, 12, 400, colors.text3, "center");

  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("render"))), "image/png"));
}

/**
 * Hands the PNG to the system share sheet where the browser has one for files, and downloads it
 * otherwise. Returns false when the person dismissed the share sheet.
 */
export async function shareImage(blob: Blob, filename: string, title: string): Promise<boolean> {
  const file = new File([blob], filename, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return true;
    } catch (error) {
      if ((error as DOMException).name === "AbortError") return false;
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}
