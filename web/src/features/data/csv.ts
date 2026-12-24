import { t } from "@/i18n";
import { escapeCell } from "./cell";
import { fixed, formatDay } from "./format";
import { type ShiftReport, totalsByCurrency } from "./report";

/** The PDF's sum label without its colon. */
const csvSumLabel = () => t("data.export.pdf.sumLabel").replaceAll(":", "");

/**
 * generateCSV: UTF-8, `;` between cells, `\n` line ends, one row per shift in order, then one
 * totals row per currency. Numbers use "." and two decimals whatever the locale.
 */
export function buildCsv(report: ShiftReport, locale: string): string {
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
    fixed(shift.hours),
    fixed(shift.baseWage),
    fixed(shift.supplement),
    fixed(shift.total),
    shift.currency,
  ]);

  const totalsRows = totalsByCurrency(report).map((totals) => [
    csvSumLabel(),
    "",
    "",
    "",
    "",
    fixed(totals.hours),
    fixed(totals.base),
    fixed(totals.supplement),
    fixed(totals.total),
    totals.currency,
  ]);

  return [headers, ...rows, ...totalsRows].map((row) => row.map(escapeCell).join(";")).join("\n") + "\n";
}
