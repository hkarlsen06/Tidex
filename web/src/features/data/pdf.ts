import type { jsPDF } from "jspdf";
import { t } from "@/i18n";
import { endTimeText } from "@/features/shifts/time";
import { formatDay, formatNumber } from "./format";
import { englishLabel, englishLocale, englishOtherCurrency, OTHER_CURRENCY, PDF_LABELS, type PdfLabel, printsIn } from "./pdfLanguage";
import { type DateRange, periodText } from "./period";
import { type ExportedShift, type ShiftReport, totalsByCurrency, totalsOf } from "./report";

/** The TTF files as binary strings: Inter, subset to Latin, Greek and Cyrillic (fonts/subset.py). */
export type PdfFonts = { regular: string; semibold: string; bold: string };

export type PdfInput = {
  report: ShiftReport;
  range: DateRange;
  locale: string;
  userName: string;
  /** The account's email: the name field falls back to it, and it sits under the name. */
  userContact: string;
  fonts: PdfFonts;
  /** The brand mark as a PNG data URL, drawn top right. */
  logo: string | null;
};

type Weight = "regular" | "semibold" | "bold";
type Align = "left" | "right";
type Rgb = [number, number, number];
type Column = { title: string; width: number; align: Align };
type Field = { label: string; value: string; detail?: string; width: number };

// DataSettingsViewModel.generatePDF draws an A4 portrait page in points with these measures.
const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const MARGIN = 40;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const FOOTER_Y = PAGE_HEIGHT - 30;
const BOTTOM_LIMIT = PAGE_HEIGHT - 50;
const CELL_PADDING = 6;
const TABLE_HEADER_HEIGHT = 22;
const MONTH_HEADER_HEIGHT = 26;
const ROW_HEIGHT = 18;
const TOTALS_HEIGHT = 30;
/** Where the weekday starts in the date cell, after the day number. */
const WEEKDAY_X = 22;

// Paper is always white, so the brand blue and greys are the light-appearance ones.
const BRAND: Rgb = [37, 99, 235];
const BRAND_TINT = BRAND.map((c) => 255 - (255 - c) * 0.07) as Rgb;
const TEXT: Rgb = [20, 20, 20];
const TEXT_SECONDARY: Rgb = [97, 97, 97];
const ZEBRA: Rgb = [246, 246, 246];
const LINE: Rgb = [204, 204, 204];

const FAMILY: Record<Weight, string> = { regular: "Inter", semibold: "InterSemiBold", bold: "InterBold" };
const FILE: Record<Weight, string> = { regular: "Inter-Regular.ttf", semibold: "Inter-SemiBold.ttf", bold: "Inter-Bold.ttf" };

type Style = { weight: Weight; size: number; color: Rgb; align?: Align };
const S = {
  title: { weight: "bold", size: 17, color: TEXT },
  wordmark: { weight: "semibold", size: 13, color: BRAND },
  value: { weight: "semibold", size: 11, color: TEXT },
  meta: { weight: "regular", size: 9, color: TEXT_SECONDARY },
  label: { weight: "semibold", size: 8, color: TEXT_SECONDARY },
  figure: { weight: "regular", size: 14, color: TEXT },
  figureStrong: { weight: "bold", size: 14, color: TEXT },
  month: { weight: "semibold", size: 10, color: TEXT },
  row: { weight: "regular", size: 9.5, color: TEXT_SECONDARY },
  rowDark: { weight: "regular", size: 9.5, color: TEXT },
  rowStrong: { weight: "semibold", size: 9.5, color: TEXT },
  total: { weight: "bold", size: 10, color: TEXT },
} satisfies Record<string, Style>;

type Rect = { x: number; y: number; w: number; h: number };

/** Existing labels end with a colon; headings and card labels read better without it. */
const trimLabel = (text: string) => text.replace(/^[:\s ]+|[:\s ]+$/g, "");

/** Draws the report. Fonts, locale and the brand mark come in as data, so this runs anywhere. */
export async function buildPdf(input: PdfInput): Promise<Blob> {
  const { jsPDF: PDF } = await import("jspdf");
  const { report, range, userName, userContact } = input;
  const { shifts, currency } = report;

  const doc = new PDF({ unit: "pt", format: "a4", orientation: "portrait", compress: true });
  const hasGlyph = registerFonts(doc, input.fonts);
  // A language the fonts can't print gets the report in English, with English dates and digits.
  const ownLanguage = printsIn(hasGlyph, [...PDF_LABELS.map((key) => t(key)), t(OTHER_CURRENCY, "")], input.locale);
  const locale = ownLanguage ? input.locale : englishLocale(input.locale);
  const label = ownLanguage ? (key: PdfLabel) => t(key) : englishLabel;
  const otherCurrency = ownLanguage ? (amount: string) => t(OTHER_CURRENCY, amount) : englishOtherCurrency;

  const title = label("data.export.pdf.documentTitle");
  doc.setProperties({ title, author: userName || "Tidex", creator: "Tidex" });

  const text = (value: string, rect: Rect, style: Style) => draw(doc, value, rect, style);
  // Pay is never added across currencies. The figures at the top are the main currency's, and the
  // table ends with one sum row per currency.
  const byCurrency = totalsByCurrency(report);
  const mixed = byCurrency.length > 1;
  const totals = byCurrency.find((entry) => entry.currency === currency) ?? { currency, ...totalsOf([]) };
  const hours = totalsOf(shifts).hours;
  const money = (value: number) => `${formatNumber(value, 0, locale)} ${currency}`;
  const upper = (value: string) => value.toLocaleUpperCase(locale);

  const countOf = (type: ExportedShift["type"]) => shifts.filter((shift) => shift.type === type).length;
  const shiftTypeText = [
    `${label("data.export.pdf.weekdays")} ${countOf(0)}`,
    `${label("data.export.pdf.saturdays")} ${countOf(1)}`,
    `${label("data.export.pdf.sundaysHolidays")} ${countOf(2)}`,
    ...byCurrency.filter((entry) => entry !== totals).map((entry) => otherCurrency(`${formatNumber(entry.total, 0, locale)} ${entry.currency}`)),
  ].join("   ·   ");

  // Month subtotals only help when the report spans more than one month, and would add currencies.
  const monthTotals = new Map<string, number[]>();
  for (const key of new Set(shifts.map((shift) => shift.date.slice(0, 7)))) {
    const month = totalsOf(shifts.filter((shift) => shift.date.startsWith(key)));
    monthTotals.set(key, [month.hours, month.base, month.supplement, month.total]);
  }
  const showsMonthTotals = monthTotals.size > 1 && !mixed;
  const showsJob = new Set(shifts.map((shift) => shift.jobName).filter(Boolean)).size > 1;

  // Widths add up to the content width. Without a job column the time column takes the spare
  // width, so the money columns stay against the right edge.
  const JOB_WIDTH = 81;
  const DATE_WIDTH = 60;
  const timeTitle = `${label("data.export.table.start")}–${label("data.export.table.end")}`;
  const timeWidth = showsJob ? 80 : 80 + JOB_WIDTH;
  // A language with long weekday names ("Thứ 2", "Ceturtd.") gets a wider date column, from the
  // time column as far as the times still fit there.
  const weekdayWidth = Math.max(...Array.from({ length: 7 }, (_, day) => measure(doc, formatDay(`2026-06-0${day + 1}`, locale, { weekday: "short" }), S.row)));
  const timeNeed = Math.ceil(Math.max(measure(doc, upper(timeTitle), S.label), measure(doc, "00:00–00:00", S.rowDark))) + CELL_PADDING * 2;
  const dateGrowth = Math.max(0, Math.min(Math.ceil(weekdayWidth) + WEEKDAY_X + CELL_PADDING * 2 - DATE_WIDTH, timeWidth - timeNeed));
  const columns: Column[] = [
    { title: label("data.export.table.date"), width: DATE_WIDTH + dateGrowth, align: "left" },
    { title: timeTitle, width: timeWidth - dateGrowth, align: "left" },
    ...(showsJob ? [{ title: label("data.export.table.job"), width: JOB_WIDTH, align: "left" } satisfies Column] : []),
    { title: label("data.export.table.hours"), width: 54, align: "right" },
    { title: label("data.export.table.base"), width: 78, align: "right" },
    { title: label("data.export.table.supplement"), width: 78, align: "right" },
    { title: label("data.export.table.total"), width: 84, align: "right" },
  ];
  const hoursColumn = columns.length - 4;
  const totalColumn = columns.length - 1;
  const columnX = columns.map((_, index) => MARGIN + columns.slice(0, index).reduce((acc, column) => acc + column.width, 0));

  const periodLine = periodText(range, locale);
  const monthFormat: Intl.DateTimeFormatOptions = { year: "numeric", month: "long" };
  let pageNumber = 0;
  let y = 0;

  const cell = (column: number, height: number): Rect => ({
    x: columnX[column] + CELL_PADDING,
    y,
    w: columns[column].width - CELL_PADDING * 2,
    h: height,
  });

  const line = (from: number, to: number, at: number, color: Rgb, width: number) => {
    doc.setDrawColor(...color);
    doc.setLineWidth(width);
    doc.line(from, at, to, at);
  };
  const vline = (x: number, from: number, to: number) => {
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.75);
    doc.line(x, from, x, to);
  };
  const fill = (rect: Rect, color: Rgb, radius: number) => {
    doc.setFillColor(...color);
    doc.roundedRect(rect.x, rect.y, rect.w, rect.h, radius, radius, "F");
  };

  function drawChrome() {
    text(title, { x: MARGIN, y: MARGIN, w: CONTENT_WIDTH - 140, h: 24 }, S.title);

    // The mark sits top right, the way a letterhead carries a company mark.
    const wordmarkWidth = Math.ceil(measure(doc, "Tidex", S.wordmark)) + 2;
    let markX = PAGE_WIDTH - MARGIN - wordmarkWidth;
    text("Tidex", { x: markX, y: MARGIN, w: wordmarkWidth, h: 24 }, S.wordmark);
    if (input.logo) {
      const size = 15;
      markX -= size + 5;
      doc.addImage(input.logo, "PNG", markX, MARGIN + 4.5, size, size);
    }
    line(MARGIN, PAGE_WIDTH - MARGIN, MARGIN + 34, LINE, 0.75);

    text("tidex.no", { x: MARGIN, y: FOOTER_Y, w: 200, h: 12 }, S.meta);
    text(String(pageNumber), { x: PAGE_WIDTH - MARGIN - 60, y: FOOTER_Y, w: 60, h: 12 }, { ...S.meta, align: "right" });
  }

  function drawDetails() {
    const top = MARGIN + 50;
    const nameValue = userName || userContact;
    const nameDetail = userName && userContact ? userContact : undefined;
    const generated = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", calendar: "gregory" }).format(report.generatedAt);
    // The export time is last and ends at the margin. A long one, such as "May 28, 2026 at
    // 10:48 PM", takes the width it lacks from the period.
    const exportedWidth = Math.max(140, Math.ceil(measure(doc, generated, S.value)));
    const fields: Field[] = [
      { label: label("data.export.pdf.periodLabel"), value: periodLine, width: 345 - exportedWidth },
      { label: trimLabel(label("data.export.pdf.exportedLabel")), value: generated, width: exportedWidth },
    ];
    if (nameValue) fields.unshift({ label: label("data.export.pdf.nameLabel"), value: nameValue, detail: nameDetail, width: 170 });

    let x = MARGIN;
    for (const field of fields) {
      const w = field === fields.at(-1) ? field.width : field.width - 12;
      text(upper(field.label), { x, y: top, w, h: 12 }, S.label);
      text(field.value, { x, y: top + 14, w, h: 16 }, S.value);
      if (field.detail) text(field.detail, { x, y: top + 30, w, h: 12 }, S.meta);
      x += field.width;
    }
    y = top + 60;
  }

  function drawTotals() {
    const top = y;
    const height = 52;
    for (const at of [top, top + height]) line(MARGIN, PAGE_WIDTH - MARGIN, at, LINE, 0.75);

    // Widths add up to the content width and leave room for six-figure amounts.
    const figures: Field[] = [
      { label: trimLabel(label("data.export.pdf.totalPay")), value: money(totals.total), width: 125 },
      { label: label("data.export.pdf.basePay"), value: money(totals.base), width: 125 },
      { label: label("data.export.pdf.supplements"), value: money(totals.supplement), width: 110 },
      { label: label("stats.hours"), value: formatNumber(hours, 2, locale), width: 85 },
      { label: label("stats.shifts"), value: String(shifts.length), width: 70 },
    ];
    let x = MARGIN;
    figures.forEach((figure, index) => {
      const inset = index === 0 ? 0 : 12;
      if (index > 0) vline(x, top + 12, top + height - 12);
      const w = figure.width - inset - 6;
      text(upper(figure.label), { x: x + inset, y: top + 11, w, h: 12 }, S.label);
      text(figure.value, { x: x + inset, y: top + 25, w, h: 18 }, index === 0 ? S.figureStrong : S.figure);
      x += figure.width;
    });

    y = top + height + 8;
    text(shiftTypeText, { x: MARGIN, y, w: CONTENT_WIDTH, h: 14 }, S.meta);
    y += 34;
  }

  function drawTableHeader() {
    columns.forEach((column, index) => {
      text(upper(column.title), cell(index, TABLE_HEADER_HEIGHT - 4), { ...S.label, align: column.align });
    });
    line(MARGIN, PAGE_WIDTH - MARGIN, y + TABLE_HEADER_HEIGHT - 4, LINE, 0.75);
    y += TABLE_HEADER_HEIGHT;
  }

  function drawMonthHeader(monthTitle: string, key: string) {
    y += 4;
    const band = MONTH_HEADER_HEIGHT - 6;
    fill({ x: MARGIN, y, w: CONTENT_WIDTH, h: band }, BRAND_TINT, 4);
    text(monthTitle, { x: MARGIN + CELL_PADDING, y, w: 220, h: band }, S.month);
    const values = monthTotals.get(key);
    if (showsMonthTotals && values) {
      values.forEach((value, offset) => {
        text(formatNumber(value, offset === 0 ? 2 : 0, locale), cell(hoursColumn + offset, band), { ...S.rowStrong, align: "right" });
      });
    }
    y += MONTH_HEADER_HEIGHT - 4;
  }

  function beginPage() {
    if (pageNumber > 0) doc.addPage("a4", "portrait");
    pageNumber += 1;
    drawChrome();
    if (pageNumber === 1) {
      drawDetails();
      drawTotals();
    } else {
      const continuation = userName ? `${userName}  ·  ${periodLine}` : periodLine;
      text(continuation, { x: MARGIN, y: MARGIN + 44, w: CONTENT_WIDTH, h: 14 }, S.meta);
      y = MARGIN + 72;
    }
    drawTableHeader();
  }

  beginPage();

  // The month on the current page. A page break clears it so the month header repeats.
  let pageMonthKey: string | null = null;
  let rowInMonth = 0;
  for (const shift of shifts) {
    const monthKey = shift.date.slice(0, 7);
    const required = ROW_HEIGHT + (monthKey !== pageMonthKey ? MONTH_HEADER_HEIGHT : 0);
    if (y + required > BOTTOM_LIMIT) {
      beginPage();
      pageMonthKey = null;
    }
    if (monthKey !== pageMonthKey) {
      drawMonthHeader(formatDay(shift.date, locale, monthFormat), monthKey);
      pageMonthKey = monthKey;
      rowInMonth = 0;
    }
    if (rowInMonth % 2 === 1) fill({ x: MARGIN, y, w: CONTENT_WIDTH, h: ROW_HEIGHT }, ZEBRA, 3);

    // The day number right-aligned, the weekday after it, so the column scans cleanly.
    const dateRect = cell(0, ROW_HEIGHT);
    text(String(Number(shift.date.slice(8, 10))), { ...dateRect, w: 16 }, { ...S.rowStrong, align: "right" });
    text(formatDay(shift.date, locale, { weekday: "short" }), { ...dateRect, x: dateRect.x + WEEKDAY_X, w: dateRect.w - WEEKDAY_X }, S.row);

    const values = [
      `${shift.startTime}–${endTimeText(shift.endTime)}`,
      ...(showsJob ? [shift.jobName] : []),
      formatNumber(shift.hours, 2, locale),
      formatNumber(shift.baseWage, 0, locale),
      shift.supplement === 0 ? "–" : formatNumber(shift.supplement, 0, locale),
      formatNumber(shift.total, 0, locale) + (shift.currency === currency ? "" : ` ${shift.currency}`),
    ];
    values.forEach((value, offset) => {
      const column = offset + 1;
      const style = column === totalColumn ? S.rowStrong : column === 1 ? S.rowDark : S.row;
      text(value, cell(column, ROW_HEIGHT), { ...style, align: columns[column].align });
    });
    y += ROW_HEIGHT;
    rowInMonth += 1;
  }

  // The sum rows stay together on a page.
  if (y + TOTALS_HEIGHT * byCurrency.length > BOTTOM_LIMIT) beginPage();
  y += 6;
  line(MARGIN, PAGE_WIDTH - MARGIN, y, TEXT, 1);
  y += 4;
  const totalRowHeight = TOTALS_HEIGHT - 10;
  for (const entry of byCurrency) {
    text(trimLabel(label("data.export.pdf.sumLabel")), { x: MARGIN + CELL_PADDING, y, w: 200, h: totalRowHeight }, S.total);
    [
      formatNumber(entry.hours, 2, locale),
      formatNumber(entry.base, 0, locale),
      formatNumber(entry.supplement, 0, locale),
      formatNumber(entry.total, 0, locale) + (mixed ? ` ${entry.currency}` : ""),
    ].forEach((value, offset) => text(value, cell(hoursColumn + offset, totalRowHeight), { ...S.total, align: "right" }));
    y += totalRowHeight;
  }

  return doc.output("blob");
}

/** Adds the three weights. Returns whether all of them hold a character, by its code point. */
export function registerFonts(doc: jsPDF, fonts: PdfFonts): (code: number) => boolean {
  const weights = Object.keys(FAMILY) as Weight[];
  for (const weight of weights) {
    doc.addFileToVFS(FILE[weight], fonts[weight]);
    doc.addFont(FILE[weight], FAMILY[weight], "normal");
  }
  const parsed = weights.map((weight) => {
    const font = doc.setFont(FAMILY[weight], "normal").getFont() as unknown as { metadata: { characterToGlyph(code: number): number } };
    return font.metadata;
  });
  return (code) => parsed.every((font) => font.characterToGlyph(code) !== 0);
}

function setStyle(doc: jsPDF, style: Style) {
  doc.setFont(FAMILY[style.weight], "normal");
  doc.setFontSize(style.size);
  doc.setTextColor(...style.color);
}

function measure(doc: jsPDF, value: string, style: Style): number {
  setStyle(doc, style);
  return doc.getTextWidth(value);
}

/** Draws `value` centred vertically in `rect`, cut with an ellipsis where it would overflow. */
function draw(doc: jsPDF, value: string, rect: Rect, style: Style) {
  if (value === "") return;
  setStyle(doc, style);
  let shown = value;
  if (doc.getTextWidth(shown) > rect.w) {
    const chars = [...value];
    while (chars.length > 1 && doc.getTextWidth(`${chars.join("")}…`) > rect.w) chars.pop();
    shown = `${chars.join("")}…`;
  }
  const right = style.align === "right";
  doc.text(shown, right ? rect.x + rect.w : rect.x, rect.y + rect.h / 2, { align: right ? "right" : "left", baseline: "middle" });
}
