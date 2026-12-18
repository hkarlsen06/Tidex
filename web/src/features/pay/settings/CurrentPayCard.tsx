import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useId, useMemo } from "react";
import type { WageSnapshotRow } from "@/data/reads";
import { t } from "@/i18n";
import { Button } from "@/ui/Button";
import { Collapse } from "@/ui/Collapse";
import { DateField } from "@/ui/DateTimeField";
import { fade, spring } from "@/ui/motion";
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
  /** Starts a dated pay change: the "what changed" checklist. */
  onSomethingChanged: () => void;
};

/** The job's pay as it applies on a date, one tappable row per part (CurrentPayCard.swift). */
export function CurrentPayCard({ date, onDateChange, snapshots, currency, schedule, halfTaxMonth, today, onOpen, onSomethingChanged }: CurrentPayCardProps) {
  const hintId = useId();
  const summary = useMemo(() => paySettingsSummary(currency), [currency]);
  const isToday = date === today;
  const size = useReducedMotion() ? { duration: 0 } : spring.size;
  // Closed, Today takes back the row's gap before the date field.
  const todayClosed = { width: 0, marginInlineStart: 0, marginInlineEnd: -8, opacity: 0, overflow: "hidden" };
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
        resizes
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
    <PaySettingsSection>
      {/* The header: the card's name on the left, the date it shows on the right. */}
      <div className="flex min-h-13 items-center gap-3 px-4 py-1.5">
        <h2 className="min-w-0 flex-1 text-headline font-semibold text-text">{t("settings.pay.current.header")}</h2>
        <div className="flex shrink-0 items-center gap-2" data-testid="pay-settings.work-date">
          {/* Today opens its own width, so the field next to it narrows instead of jumping. */}
          <AnimatePresence initial={false}>
            {!isToday && (
              <motion.div
                key="today"
                className="shrink-0"
                initial={todayClosed}
                animate={{ width: "auto", marginInlineStart: 0, marginInlineEnd: 0, opacity: 1, transition: { default: size, opacity: fade.in }, transitionEnd: { overflow: "visible" } }}
                exit={{ ...todayClosed, transition: { default: size, opacity: fade.out } }}
              >
                <Button variant="plain" onClick={() => onDateChange(today)}>
                  {t("common.today")}
                </Button>
              </motion.div>
            )}
          </AnimatePresence>
          <DateField label={t("settings.pay.current.checkDate")} hideLabel value={date} onValueChange={(next) => next && onDateChange(next)} />
        </div>
      </div>
      {wage && (
        <>
          <PaySettingsSummaryRow
            resizes
            title={t("settings.pay.review.hourlyWage")}
            value={summary.hourlyWage(wage)}
            subtitle={summary.wageSource(wage)}
            onClick={() => onOpen("wage")}
            testId="pay-settings.current.wage"
          />
          <PaySettingsSummaryRow
            resizes
            title={t("settings.pay.editor.supplementsTitle")}
            value={summary.supplements(wage)}
            onClick={() => onOpen("supplements")}
            testId="pay-settings.current.supplements"
          />
          <PaySettingsSummaryRow
            resizes
            title={t("settings.pay.editor.overtime.title")}
            value={summary.overtime(wage)}
            onClick={() => onOpen("overtime")}
            testId="pay-settings.current.overtime"
          />
          <PaySettingsSummaryRow
            resizes
            title={t("settings.pay.editor.breakTitle")}
            value={summary.breaks(wage)}
            onClick={() => onOpen("breaks")}
            testId="pay-settings.current.breaks"
          />
        </>
      )}
      {context.taxSnapshot && (
        <PaySettingsSummaryRow
          resizes
          title={t("settings.pay.editor.taxTitle")}
          value={summary.taxOn(context)}
          subtitle={taxPayoutNote(context)}
          onClick={() => onOpen("tax")}
          testId="pay-settings.review-tax"
        />
      )}
      <Collapse open={!context.wageSnapshot || !context.taxSnapshot}>
        <p className="p-4 text-footnote text-warning">{t("settings.pay.review.missingSettings")}</p>
      </Collapse>
      {paydayRow()}
      <PaySettingsSummaryRow
        resizes
        title={t("settings.pay.period.title")}
        value={periodTitle(periodOn(schedule, date))}
        onClick={() => onOpen("payPeriod")}
        testId="pay-settings.current.pay-period"
      />
      <div className="p-4">
        <Button block onClick={onSomethingChanged} aria-describedby={hintId} data-testid="pay-history.add-change">
          {t("settings.pay.current.somethingChanged")}
        </Button>
        <span id={hintId} className="sr-only">
          {t("settings.pay.timeline.addChangeHint")}
        </span>
      </div>
    </PaySettingsSection>
  );
}
