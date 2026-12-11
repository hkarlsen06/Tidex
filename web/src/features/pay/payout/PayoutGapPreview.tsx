import { t } from "@/i18n";
import { adjustedPayout } from "../model/schedule";
import type { PayoutGap } from "../model/payout";
import { PaySettingsSection } from "../settings/PaySettingsSection";
import { formatLongDate, formatMonth, formatWindow } from "./format";

/** A payday change that moves a payout into the month before or after shows both payouts (PayoutGapPreview). */
export function PayoutGapPreview({ gap, today, className }: { gap: PayoutGap; today?: string; className?: string }) {
  const month = formatMonth(gap.month);
  const title = gap.kind === "twoPayouts" ? t("settings.pay.payday.twoPayouts", month) : t("settings.pay.payday.noPayout", month);
  return (
    <PaySettingsSection title={title} className={className}>
      {[gap.lastBefore, gap.firstAfter].map((window) => (
        <div key={window.start} className="min-h-13 px-4 py-2">
          <span className="block text-body text-text">{formatWindow(window, today)}</span>
          <span className="block text-footnote text-text-2">{t("settings.pay.current.paidOn", formatLongDate(adjustedPayout(window), today))}</span>
        </div>
      ))}
    </PaySettingsSection>
  );
}
