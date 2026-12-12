import { ChevronDown } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { PAY_PERIOD_HISTORY_LIMIT, PAYDAY_HISTORY_LIMIT, type PayWindow } from "@payroll";
import { t } from "@/i18n";
import { ErrorBanner } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { useRowMotion } from "@/ui/rowMotion";
import {
  chooseWindow,
  earlierWindows,
  firstWindowStartingWith,
  payoutChangeGaps,
  type PayoutChangeDraft,
  payoutExceedsPaydayLimit,
  payoutExceedsPeriodLimit,
  periodExample,
  replacedChanges,
  showsPayday,
  upcomingWindows,
} from "../model/payout";
import { adjustedPayout } from "../model/schedule";
import { PaySettingsSection } from "../settings/PaySettingsSection";
import { DayOfMonthGrid } from "./DayOfMonthGrid";
import { formatLongDate, formatWindow } from "./format";
import { PayChoiceGroup, PayChoiceRow } from "./PayChoiceRow";
import { PayPeriodEditor } from "./PayPeriodEditor";
import { PayoutGapPreview } from "./PayoutGapPreview";

/** The new payday and pay period, and the first pay period they apply to (PayoutChangeSection.swift). */
export function PayoutChangeSection({
  draft,
  onChange,
  today,
}: {
  draft: PayoutChangeDraft;
  onChange: (draft: PayoutChangeDraft) => void;
  today: string;
}) {
  const [showsEarlier, setShowsEarlier] = useState(() => earlierWindows(draft).some((w) => w.start === draft.payday.windowStart));
  const upcoming = upcomingWindows(draft);
  const earlier = earlierWindows(draft);
  const rowMotion = useRowMotion();
  const previewMotion = useRowMotion(24);

  const footer =
    showsPayday(draft) && replacedChanges(draft.payday).length > 0
      ? `${t("settings.pay.payout.changeHelp")} ${t("settings.pay.payday.replacesLater")}`
      : t("settings.pay.payout.changeHelp");

  /**
   * Each choice shows the first pay period paid under the change when it starts there. A new pay
   * period changes every choice, so the rows keep their places and only a row added or taken away
   * at the end moves.
   */
  const rows = (windows: PayWindow[]) => {
    const selected = windows.findIndex((window) => window.start === draft.payday.windowStart);
    return (
      <AnimatePresence initial={false}>
        {windows.map((window, index) => {
          const first = firstWindowStartingWith(draft, window);
          return (
            <motion.div key={index} {...rowMotion}>
              <PayChoiceRow
                title={formatWindow(first, today)}
                subtitle={t("settings.pay.current.paidOn", formatLongDate(adjustedPayout(first), today))}
                selected={index === selected}
                focusable={index === Math.max(0, selected)}
                onSelect={() => onChange(chooseWindow(draft, window))}
              />
            </motion.div>
          );
        })}
      </AnimatePresence>
    );
  };

  return (
    <div>
      {/* A two-weekly pay period has no payday of the month, so the grid and the space under it fold away. */}
      <Collapse open={showsPayday(draft)}>
        <div className="pb-6">
          <PaySettingsSection title={t("settings.pay.payday.newDay")}>
            <DayOfMonthGrid
              value={draft.payday.newDay}
              onChange={(newDay) => onChange({ ...draft, payday: { ...draft.payday, newDay } })}
              aria-label={t("settings.pay.payday.newDay")}
            />
          </PaySettingsSection>
        </div>
      </Collapse>
      <div className="flex flex-col gap-6">
        {draft.changesPeriod && (
          <PayPeriodEditor
            value={draft.period}
            onChange={(period) => onChange({ ...draft, period })}
            payrollDay={draft.payday.newDay}
            example={periodExample(draft)}
            today={today}
          />
        )}

        <PaySettingsSection title={t("settings.pay.payday.startsWith")} footer={showsEarlier ? undefined : footer}>
          <PayChoiceGroup label={t("settings.pay.payday.startsWith")}>{rows(upcoming)}</PayChoiceGroup>
          <Collapse open={!showsEarlier && earlier.length > 0}>
            <button
              type="button"
              onClick={() => setShowsEarlier(true)}
              className="flex min-h-13 w-full items-center justify-between gap-3 px-4 py-2 text-start text-body text-link row-interactive"
            >
              {t("settings.pay.payout.earlierPeriods")}
              <ChevronDown className="size-4 text-text-3" aria-hidden />
            </button>
          </Collapse>
        </PaySettingsSection>
        <Collapse open={showsEarlier} gap={24}>
          <PaySettingsSection title={t("settings.pay.payout.earlierPeriods")} footer={footer}>
            <PayChoiceGroup label={t("settings.pay.payout.earlierPeriods")}>{rows(earlier)}</PayChoiceGroup>
          </PaySettingsSection>
        </Collapse>

        <AnimatePresence initial={false}>
          {payoutChangeGaps(draft).map((gap) => (
            <motion.div key={gap.month} {...previewMotion}>
              <PayoutGapPreview gap={gap} today={today} />
            </motion.div>
          ))}
        </AnimatePresence>
        <Collapse open={payoutExceedsPaydayLimit(draft)} gap={24}>
          <ErrorBanner>{t("settings.pay.payday.limit", PAYDAY_HISTORY_LIMIT)}</ErrorBanner>
        </Collapse>
        <Collapse open={payoutExceedsPeriodLimit(draft)} gap={24}>
          <ErrorBanner>{t("settings.pay.period.limit", PAY_PERIOD_HISTORY_LIMIT)}</ErrorBanner>
        </Collapse>
      </div>
    </div>
  );
}
