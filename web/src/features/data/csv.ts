import { t } from "@/i18n";
import { fixed, formatDay } from "./format";
import { totalsOf, type ShiftReport } from "./report";

/** A value with `;`, a quote or a line break is quoted, with `"` doubled. */
const escapeCell = (value: string) => (/[;"\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);

/** The PDF's sum label without its colon. */
const csvSumLabel = () => t("data.export.pdf.sumLabel").replaceAll(":", "");

/**
 * generateCSV: UTF-8, `;` between cells, `\n` line ends, one row per shift in order, then the
 * totals row. Numbers use "." and two decimals whatever the locale.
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
  ];

  const rows = report.shifts.map((shift) => [
    formatDay(shift.date, locale, { year: "numeric", month: "2-digit", day: "2-digit" }),
    formatDay(shift.date, locale, { weekday: "short" }),
    shift.jobName,
    shift.startTime,
    shift.endTime,
    fixed(shift.hours),
    fixed(shift.baseWage),
    fixed(shift.supplement),
    fixed(shift.total),
  ]);

  const totals = totalsOf(report.shifts);
  const totalsRow = [csvSumLabel(), "", "", "", "", fixed(totals.hours), fixed(totals.base), fixed(totals.supplement), fixed(totals.total)];

  return [headers, ...rows, totalsRow].map((row) => row.map(escapeCell).join(";")).join("\n") + "\n";
}
