import { t } from "@/i18n";
import { escapeCell } from "./cell";
import { fixed, formatDay } from "./format";
import { type ShiftReport, totalsByCurrency } from "./report";

/** The PDF's sum label without its colon. */
const csvSumLabel = () => t("data.export.pdf.sumLabel").replaceAll(":", "");

/**
 * generateCSV: UTF-8, `;` between cells, `\n` line ends, one row per shift in order, then one
 * totals row per currency. Numbers have two decimals after the locale's own comma or period, because
 * a spreadsheet reads "1200.00" as text where numbers are written with a comma.
 */
export function buildCsv(report: ShiftReport, locale: string): string {
  const comma = new Intl.NumberFormat(locale).formatToParts(1.5).some((part) => part.type === "decimal" && part.value === ",");
  const number = (value: number) => (comma ? fixed(value).replace(".", ",") : fixed(value));
  const headers = [
    t("data.export.table.date"),
    t("data.export.table.day"),
    t("data.export.table.job"),
    t("data.export.table.start"),
    t("data.export.table.end"),
    t("data.export.table.hours"),
    t("data.export.csv.basePay"),
    t("data.export.table.supplement"),
    t("data.export.table.total"),
    // Last, so the columns before it keep their place for older spreadsheets.
    t("settings.pay.global.currency"),
  ];

  const rows = report.shifts.map((shift) => [
    formatDay(shift.date, locale, { year: "numeric", month: "numeric", day: "numeric" }),
    formatDay(shift.date, locale, { weekday: "short" }),
    shift.jobName,
    shift.startTime,
    shift.endTime,
    number(shift.hours),
    number(shift.baseWage),
    number(shift.supplement),
    number(shift.total),
    shift.currency,
  ]);

  const totalsRows = totalsByCurrency(report).map((totals) => [
    csvSumLabel(),
    "",
    "",
    "",
    "",
    number(totals.hours),
    number(totals.base),
    number(totals.supplement),
    number(totals.total),
    totals.currency,
  ]);

  return [headers, ...rows, ...totalsRows].map((row) => row.map(escapeCell).join(";")).join("\n") + "\n";
}
