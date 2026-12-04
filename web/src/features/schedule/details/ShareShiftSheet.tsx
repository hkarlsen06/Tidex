import type { PricedShift } from "@payroll";
import { useCallback } from "react";
import { t } from "@/i18n";
import { ShareImageSheet } from "./ShareImageSheet";
import { renderShiftCard } from "./shareCard";

/**
 * ShareOptionsSheet: the shift card as an image, with the earnings or without them. A friend's
 * shift without shared earnings has no figures to show, so `withEarnings` leaves that option out.
 */
export function ShareShiftSheet({
  shift,
  currency,
  open,
  onOpenChange,
  withEarnings = true,
}: {
  shift: PricedShift | null;
  currency: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  withEarnings?: boolean;
}) {
  const render = useCallback((includeEarnings: boolean) => renderShiftCard(shift!, currency, includeEarnings), [shift, currency]);
  return (
    <ShareImageSheet
      open={open && shift !== null}
      onOpenChange={onOpenChange}
      title={t("shifts.shareTitle")}
      filename={`tidex-shift-${shift?.shift.shift_date}.png`}
      render={render}
      withEarnings={withEarnings}
      testId="share-shift"
    />
  );
}
