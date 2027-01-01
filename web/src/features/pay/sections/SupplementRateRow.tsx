import { isValidISODate } from "@payroll";
import { useState } from "react";
import { currentLocale, t } from "@/i18n";
import { cn } from "@/ui/cn";
import { RowChevron } from "@/ui/List";
import { Sheet } from "@/ui/Sheet";
import { allWeekdays, type SupplementRate } from "../model/supplementRates";
import { PaySettingsSummaryRow } from "../settings/PaySettingsSummaryRow";
import { describeDays, describeValue, supplementSubtitle, supplementTitle } from "./supplementText";

type Props = {
  rate: SupplementRate;
  currency: string;
  style: "summary" | "admin" | "agreement" | "custom";
  addsOnTop?: boolean;
};

export function SupplementRateRow({ rate, currency, style, addsOnTop }: Props) {
  const [open, setOpen] = useState(false);
  const { rule } = rate;
  const hasDetails = !!(rule.dates || rule.shiftStartDates || rule.excludedDates || rule.excludedShiftStartDates || rule.shiftStartBefore);
  const title = style === "custom" && !hasDetails ? describeDays(rule.days, true) : supplementTitle(rate);
  const subtitle = supplementSubtitle(rate);
  const value = describeValue(rule.rate != null ? "fixed" : "percent", rule.rate ?? rule.percent ?? 0, currency);
  const showDetails = hasDetails ? () => setOpen(true) : undefined;

  const compact = (
    <>
      <span className="min-w-0 grow basis-28">
        <span className={cn("block text-text", style !== "admin" && "font-medium")}>{title}</span>
        <span className={cn("block text-text-2 tabular-nums", style !== "admin" && "text-caption")}>{subtitle}</span>
        {addsOnTop && <span className="mt-1 inline-block rounded-full bg-surface px-2 py-0.5 text-caption2 text-text-2">{t("supplements.addOnTop.tag")}</span>}
      </span>
      <span className="ms-auto flex items-center gap-1 text-end font-semibold text-link tabular-nums">
        {value}
        {hasDetails && <RowChevron />}
      </span>
    </>
  );
  const layout = cn("flex w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-1 py-2 text-start wrap-anywhere", style === "admin" ? "text-footnote" : "text-subheadline");
  return (
    <>
      {style === "summary" ? (
        <PaySettingsSummaryRow title={title} subtitle={subtitle} value={value} onClick={showDetails} />
      ) : showDetails ? (
        <button type="button" onClick={showDetails} className={cn(layout, "row-interactive min-h-11")}>{compact}</button>
      ) : (
        <div className={layout}>{compact}</div>
      )}
      {hasDetails && (
        <Sheet open={open} onOpenChange={setOpen} title={title}>
          <div className="label-inset-lg flex flex-col gap-5 pt-2 wrap-anywhere">
            <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 font-medium tabular-nums">
              <span>{subtitle}</span>
              <span className="ms-auto text-link">{value}</span>
            </div>
            <SupplementConditions rate={rate} />
          </div>
        </Sheet>
      )}
    </>
  );
}

function SupplementConditions({ rate: { rule, kind } }: { rate: SupplementRate }) {
  if (kind === "holidayShift") return <Dates dates={rule.shiftStartDates} heading={t("settings.pay.supplements.holidayDetail")} />;
  if (kind === "holidayEve") return <Dates dates={rule.shiftStartDates} heading={t("settings.pay.supplements.eveDetail", rule.from)} />;
  return (
    <>
      {(rule.dates || rule.shiftStartDates) && !allWeekdays(rule.days) && <p>{describeDays(rule.days)}</p>}
      {rule.shiftStartBefore && (rule.from !== "00:00" || rule.to !== "24:00") && <p>{t("settings.pay.supplements.startBefore", rule.shiftStartBefore)}</p>}
      <Dates dates={rule.shiftStartDates} heading={t("settings.pay.supplements.startDates")} />
      <Dates dates={rule.dates} heading={t("settings.pay.supplements.workDates")} />
      <Dates dates={rule.excludedShiftStartDates} heading={t("settings.pay.supplements.excludedStarts")} />
      <Dates dates={rule.excludedDates} heading={t("settings.pay.supplements.excludedDates")} />
    </>
  );
}

function Dates({ dates, heading }: { dates?: string[]; heading: string }) {
  if (!dates?.length) return null;
  const formatter = new Intl.DateTimeFormat(currentLocale(), { month: "short", day: "numeric", timeZone: "UTC", calendar: "gregory" });
  const years: Record<string, string[]> = {};
  for (const date of [...new Set(dates)].sort()) {
    const year = date.slice(0, 4);
    (years[year] ??= []).push(isValidISODate(date) ? formatter.format(new Date(date)) : date);
  }
  return (
    <section className="flex flex-col gap-3">
      <p>{heading}</p>
      {Object.entries(years).map(([year, days]) => (
        <div key={year}>
          <h3 className="text-subheadline font-semibold">{year}</h3>
          <p className="mt-1 text-footnote text-text-2">{days.join(", ")}</p>
        </div>
      ))}
    </section>
  );
}
