import { useMemo } from "react";
import type { WageSnapshotRow } from "@/data/reads";
import { t } from "@/i18n";
import { Button } from "@/ui/Button";
import { DateField } from "@/ui/DateTimeField";
import type { PayChangeItem } from "../model/changeItems";
import { adjustedPayout, firstUnpaidWindow, paydayForWindowEnding, periodOn, windowContaining, type PayoutSchedule } from "../model/schedule";
import { paySettingsContext, type PaySettingsContext } from "../model/timeline";
import { everyMonth, formatLongDate } from "../payout/format";
import { PaySettingsSection } from "./PaySettingsSection";
import { isBiweekly, paySettingsSummary, periodTitle } from "./PaySettingsSummary";
import { PaySettingsSummaryRow } from "./PaySettingsSummaryRow";

export type CurrentPayCardProps = {
  /** The work date the card shows, yyyy-MM-dd. */
  date: string;
  onDateChange: (date: string) => void;
  snapshots: WageSnapshotRow[];
  currency: string;
  schedule: PayoutSchedule;
  halfTaxMonth: number | null;
  /** yyyy-MM-dd. */
  today: string;
  onOpen: (item: PayChangeItem) => void;
};

/** The job's pay as it applies on a date, one tappable row per part (CurrentPayCard.swift). */
export function CurrentPayCard({ date, onDateChange, snapshots, currency, schedule, halfTaxMonth, today, onOpen }: CurrentPayCardProps) {
  const summary = useMemo(() => paySettingsSummary(currency), [currency]);
  const isToday = date === today;
  const context = paySettingsContext(date, snapshots, schedule, halfTaxMonth);
  const nextPayout = firstUnpaidWindow(schedule, today);

  /** Tax follows the payout, so the card names the payout only when its tax differs from what the next payout gets. */
  const taxPayoutNote = (current: PaySettingsContext): string | undefined => {
    const window = windowContaining(schedule, current.workDate);
    if (window.payoutDate === nextPayout.payoutDate) return undefined;
    const next = paySettingsContext(nextPayout.start, snapshots, schedule, halfTaxMonth);
    if (summary.taxOn(next) === summary.taxOn(current)) return undefined;
    return t("settings.pay.current.taxForPayout", formatLongDate(adjustedPayout(window), today));
  };

  /** Today the row says when the next payout comes. On another date it says when that date's work is paid. */
  const paydayRow = () => {
    const window = isToday ? nextPayout : windowContaining(schedule, date);
    const payout = formatLongDate(adjustedPayout(window), today);
    return (
      <PaySettingsSummaryRow
        title={t("settings.pay.current.payday")}
        value={isBiweekly(periodOn(schedule, date)) ? t("settings.pay.period.biweekly") : everyMonth(paydayForWindowEnding(schedule, window.end))}
        subtitle={isToday ? t("settings.pay.current.nextPayout", payout) : t("settings.pay.current.payFor", formatLongDate(date, today), payout)}
        onClick={() => onOpen("payday")}
        testId="pay-settings.current.payday"
      />
    );
  };

  const wage = context.wageSnapshot;
  return (
    <PaySettingsSection title={isToday ? t("settings.pay.current.title") : t("settings.pay.current.titleOnDate", formatLongDate(date, today))}>
      {wage && (
        <>
          <PaySettingsSummaryRow
            title={t("settings.pay.review.hourlyWage")}
            value={summary.hourlyWage(wage)}
            subtitle={summary.wageSource(wage)}
            onClick={() => onOpen("wage")}
            testId="pay-settings.current.wage"
          />
          <PaySettingsSummaryRow
            title={t("settings.pay.editor.supplementsTitle")}
            value={summary.supplements(wage)}
            onClick={() => onOpen("supplements")}
            testId="pay-settings.current.supplements"
          />
          <PaySettingsSummaryRow
            title={t("settings.pay.editor.overtime.title")}
            value={summary.overtime(wage)}
            onClick={() => onOpen("overtime")}
            testId="pay-settings.current.overtime"
          />
          <PaySettingsSummaryRow
            title={t("settings.pay.editor.breakTitle")}
            value={summary.breaks(wage)}
            onClick={() => onOpen("breaks")}
            testId="pay-settings.current.breaks"
          />
        </>
      )}
      {context.taxSnapshot && (
        <PaySettingsSummaryRow
          title={t("settings.pay.editor.taxTitle")}
          value={summary.taxOn(context)}
          subtitle={taxPayoutNote(context)}
          onClick={() => onOpen("tax")}
          testId="pay-settings.review-tax"
        />
      )}
      {(!context.wageSnapshot || !context.taxSnapshot) && <p className="p-4 text-footnote text-warning">{t("settings.pay.review.missingSettings")}</p>}
      {paydayRow()}
      <PaySettingsSummaryRow
        title={t("settings.pay.period.title")}
        value={periodTitle(periodOn(schedule, date))}
        onClick={() => onOpen("payPeriod")}
        testId="pay-settings.current.pay-period"
      />
      {/* The label and the field share a line only on wider screens. On a phone the field takes its own
          full-width line, so picking a date, which adds Today, doesn't move the row around. */}
      <div className="flex flex-col gap-2 px-4 py-3 sm:min-h-13 sm:flex-row sm:items-center sm:gap-3 sm:py-1.5">
        <span className="text-body text-text" aria-hidden>
          {t("settings.pay.current.checkDate")}
        </span>
        <div className="flex items-center gap-2 sm:ms-auto" data-testid="pay-settings.work-date">
          <DateField
            label={t("settings.pay.current.checkDate")}
            hideLabel
            value={date}
            onValueChange={(next) => next && onDateChange(next)}
            className="flex-1 sm:flex-none"
          />
          {!isToday && (
            <Button variant="plain" className="-me-3" onClick={() => onDateChange(today)}>
              {t("common.today")}
            </Button>
          )}
        </div>
      </div>
    </PaySettingsSection>
  );
}
