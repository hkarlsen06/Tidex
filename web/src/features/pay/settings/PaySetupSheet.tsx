import type { ReactNode } from "react";
import type { WageSnapshotRow } from "@/data/reads";
import { currentLocale, t } from "@/i18n";
import { Button } from "@/ui/Button";
import { itemTitleKey, type PayChangeItem } from "../model/changeItems";
import { createDraft } from "../model/draft";
import { PaySheet } from "../PaySheet";
import { overtimeHourlyPay } from "@payroll";
import { overtimeRows, runtimeEnabledConfig } from "../model/overtime";
import { settingsFromRow } from "../model/settings";
import { adjustedPayout, firstUnpaidWindow, paydayForWindowEnding, periodOn, windowContaining, type PayoutSchedule } from "../model/schedule";
import { supplementDraftFromRule } from "../model/supplements";
import { paySettingsContext, processSnapshots, type PaySettingsContext } from "../model/timeline";
import { everyMonth, formatLongDate, formatWindow } from "../payout/format";
import { describeDays, describeTimes, describeValue } from "../sections/supplementText";
import { overtimeDays, overtimeRateSubtitle, overtimeRateTitle } from "../sections/overtimeText";
import { PaySettingsSection, PaySettingsText } from "./PaySettingsSection";
import { duration, isBiweekly, paySettingsSummary, percentRange, periodTitle } from "./PaySettingsSummary";
import { PaySettingsSummaryRow } from "./PaySettingsSummaryRow";

export type PaySetupSheetProps = {
  open: boolean;
  item: PayChangeItem;
  /** The work date the card showed when the row was opened, yyyy-MM-dd. */
  date: string;
  /** yyyy-MM-dd. */
  today: string;
  snapshots: WageSnapshotRow[];
  schedule: PayoutSchedule;
  currency: string;
  halfTaxMonth: number | null;
  onChange: () => void;
  onClose: () => void;
};

const halfTaxMonthName = (month: number | null) =>
  month === 11 ? t("settings.pay.global.halfTaxMonthNovember") : month === 12 ? t("settings.pay.global.halfTaxMonthDecember") : t("settings.pay.global.halfTaxMonthOff");

/** One part of a job's pay as it applies on a date, with a way to change it from today (PaySetupSheet.swift). */
export function PaySetupSheet({ open, item, date, today, snapshots, schedule, currency, halfTaxMonth, onChange, onClose }: PaySetupSheetProps) {
  const summary = paySettingsSummary(currency);
  const isToday = date === today;
  const sectionTitle = isToday ? undefined : t("settings.pay.current.titleOnDate", formatLongDate(date, today));
  const context = paySettingsContext(date, snapshots, schedule, halfTaxMonth);

  /** The "Applies to" row: the dates of the history entry holding the snapshot. */
  const appliesRow = (snapshot: WageSnapshotRow) => {
    const entry = processSnapshots(snapshots, currency, today).find((e) => e.id === snapshot.id);
    return entry ? <PaySettingsSummaryRow title={t("settings.pay.entry.period")} value={entry.dateRange} /> : null;
  };

  const work = (snapshot: WageSnapshotRow): ReactNode => {
    switch (item) {
      case "supplements": {
        const rules = settingsFromRow(snapshot).supplements.rules;
        return rules.length === 0 ? (
          <PaySettingsText>{t("settings.pay.review.rules", 0)}</PaySettingsText>
        ) : (
          rules.map((rule, index) => {
            const draft = supplementDraftFromRule(rule);
            return <PaySettingsSummaryRow key={index} title={describeDays(draft.days)} value={describeValue(draft.type, draft.value, currency, currentLocale())} subtitle={describeTimes(draft)} />;
          })
        );
      }
      case "overtime":
        return overtime(snapshot);
      case "breaks":
        return <PaySettingsText>{summary.breakSummary(snapshot)}</PaySettingsText>;
      default:
        return <PaySettingsSummaryRow title={t("settings.pay.review.hourlyWage")} value={summary.hourlyWage(snapshot)} subtitle={summary.wageSource(snapshot)} />;
    }
  };

  const overtime = (snapshot: WageSnapshotRow): ReactNode => {
    const draft = createDraft(snapshot, false);
    const config = runtimeEnabledConfig(settingsFromRow(snapshot).overtime);
    if (!config) return <PaySettingsText>{t("settings.pay.review.off")}</PaySettingsText>;
    return (
      <>
        <PaySettingsText>{t("settings.pay.review.overtimeRate", percentRange(config.rules.map((rule) => rule.percent)), duration(config.weeklyThresholdHours, "hour"))}</PaySettingsText>
        {overtimeRows(draft.overtime.rules).map((row) => (
          <div key={row.ruleIds[0]} className="flex min-h-13 items-center gap-3 px-4 py-2">
            <span className="min-w-0 flex-1">
              <span className="block text-body text-text">{row.rate ? overtimeRateTitle(row.rate) : overtimeDays(row.rule.days)}</span>
              <span className="block text-footnote text-text-2">{row.rate ? overtimeRateSubtitle(row.rate) : `${row.rule.from}–${row.rule.to}`}</span>
            </span>
            <span className="flex shrink-0 flex-col items-end tabular">
              <span className="text-body font-medium text-link">{percentRange([row.rule.percent])}</span>
              <span className="text-footnote text-text-2">{summary.perHour(overtimeHourlyPay(row.rule.percent, draft.customWage, config))}</span>
            </span>
          </div>
        ))}
      </>
    );
  };

  const tax = (snapshot: WageSnapshotRow, current: PaySettingsContext): ReactNode => {
    const payout = windowContaining(schedule, current.workDate);
    return (
      <PaySettingsSection title={sectionTitle}>
        <PaySettingsSummaryRow title={t("settings.pay.editor.taxTitle")} value={summary.taxOn(current)} />
        {(snapshot.tax_enabled ?? false) && <PaySettingsSummaryRow title={t("settings.pay.global.halfTaxMonth")} value={halfTaxMonthName(halfTaxMonth)} />}
        <PaySettingsSummaryRow title={t("settings.pay.setup.payout")} value={formatLongDate(adjustedPayout(payout), today)} />
        {appliesRow(snapshot)}
      </PaySettingsSection>
    );
  };

  const payday = (): ReactNode => {
    const window = isToday ? firstUnpaidWindow(schedule, today) : windowContaining(schedule, date);
    return (
      <PaySettingsSection title={sectionTitle}>
        <PaySettingsSummaryRow
          title={t("settings.pay.current.payday")}
          value={isBiweekly(periodOn(schedule, date)) ? t("settings.pay.period.biweekly") : everyMonth(paydayForWindowEnding(schedule, window.end))}
        />
        <PaySettingsSummaryRow title={isToday ? t("dashboard.nextPayout") : t("settings.pay.setup.payout")} value={formatLongDate(adjustedPayout(window), today)} />
        <PaySettingsSummaryRow title={t("settings.pay.setup.work")} value={formatWindow(window, today)} />
      </PaySettingsSection>
    );
  };

  const payPeriod = (): ReactNode => {
    const window = windowContaining(schedule, date);
    return (
      <PaySettingsSection title={sectionTitle}>
        <PaySettingsSummaryRow title={t("settings.pay.period.title")} value={periodTitle(periodOn(schedule, date))} />
        <PaySettingsSummaryRow title={t("settings.pay.setup.work")} value={formatWindow(window, today)} />
        <PaySettingsSummaryRow title={t("settings.pay.setup.payout")} value={formatLongDate(adjustedPayout(window), today)} />
      </PaySettingsSection>
    );
  };

  const content = (): ReactNode => {
    switch (item) {
      case "payday":
        return payday();
      case "payPeriod":
        return payPeriod();
      case "tax":
        return context.taxSnapshot ? tax(context.taxSnapshot, context) : null;
      default:
        return context.wageSnapshot ? (
          <PaySettingsSection title={sectionTitle}>
            {work(context.wageSnapshot)}
            {appliesRow(context.wageSnapshot)}
          </PaySettingsSection>
        ) : null;
    }
  };

  return (
    <PaySheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t(itemTitleKey[item])}
      footer={
        <Button block onClick={onChange} data-testid="pay-setup.change">
          {t("settings.pay.setup.change")}
        </Button>
      }
    >
      <div className="flex flex-col gap-6 pt-2">{content()}</div>
    </PaySheet>
  );
}
