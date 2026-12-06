import { ChevronDown } from "lucide-react";
import { type ReactNode, useState } from "react";
import { PAY_PERIOD_HISTORY_LIMIT, PAYDAY_HISTORY_LIMIT, type PayWindow } from "@payroll";
import { t } from "@/i18n";
import { ErrorBanner } from "@/ui";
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

  const footer =
    showsPayday(draft) && replacedChanges(draft.payday).length > 0
      ? `${t("settings.pay.payout.changeHelp")} ${t("settings.pay.payday.replacesLater")}`
      : t("settings.pay.payout.changeHelp");

  /** Each choice shows the first pay period paid under the change when it starts there. */
  const row = (window: PayWindow): ReactNode => {
    const first = firstWindowStartingWith(draft, window);
    return (
      <PayChoiceRow
        key={window.start}
        title={formatWindow(first, today)}
        subtitle={t("settings.pay.current.paidOn", formatLongDate(adjustedPayout(first), today))}
        selected={draft.payday.windowStart === window.start}
        onSelect={() => onChange(chooseWindow(draft, window))}
      />
    );
  };

  return (
    <div className="flex flex-col gap-6">
      {showsPayday(draft) && (
        <PaySettingsSection title={t("settings.pay.payday.newDay")}>
          <DayOfMonthGrid
            value={draft.payday.newDay}
            onChange={(newDay) => onChange({ ...draft, payday: { ...draft.payday, newDay } })}
            aria-label={t("settings.pay.payday.newDay")}
          />
        </PaySettingsSection>
      )}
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
        <PayChoiceGroup label={t("settings.pay.payday.startsWith")}>{upcoming.map(row)}</PayChoiceGroup>
        {!showsEarlier && earlier.length > 0 && (
          <button
            type="button"
            onClick={() => setShowsEarlier(true)}
            className="flex min-h-13 w-full items-center justify-between gap-3 px-4 text-start text-body text-link transition-colors hover:bg-surface-2/60 active:bg-surface-2"
          >
            {t("settings.pay.payout.earlierPeriods")}
            <ChevronDown className="size-4 text-text-3" aria-hidden />
          </button>
        )}
      </PaySettingsSection>
      {showsEarlier && (
        <PaySettingsSection title={t("settings.pay.payout.earlierPeriods")} footer={footer}>
          <PayChoiceGroup label={t("settings.pay.payout.earlierPeriods")}>{earlier.map(row)}</PayChoiceGroup>
        </PaySettingsSection>
      )}

      {payoutChangeGaps(draft).map((gap) => (
        <PayoutGapPreview key={gap.month} gap={gap} today={today} />
      ))}
      {payoutExceedsPaydayLimit(draft) && <ErrorBanner>{t("settings.pay.payday.limit", PAYDAY_HISTORY_LIMIT)}</ErrorBanner>}
      {payoutExceedsPeriodLimit(draft) && <ErrorBanner>{t("settings.pay.period.limit", PAY_PERIOD_HISTORY_LIMIT)}</ErrorBanner>}
    </div>
  );
}
