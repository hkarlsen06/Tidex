import type { PricedShift } from "@payroll";
import { useCallback } from "react";
import { t } from "@/i18n";
import { ShareImageOptions } from "./ShareImageSheet";
import { renderShiftCard } from "./shareCard";

type ShiftCard = {
  shift: PricedShift;
  currency: string;
  /** A friend's shift without shared earnings has no figures to show, so false leaves that option out. */
  withEarnings?: boolean;
};

const useShiftCard = (shift: PricedShift, currency: string) =>
  useCallback((includeEarnings: boolean) => renderShiftCard(shift, currency, includeEarnings), [shift, currency]);

/** The shift card as an image, with the earnings or without them, for a sheet that also shows where the shift goes. */
export function ShareShiftOptions({ shift, currency, withEarnings = true, onShared }: ShiftCard & { onShared: () => void }) {
  const render = useShiftCard(shift, currency);
  return (
    <ShareImageOptions
      title={t("shifts.shareTitle")}
      filename={`tidex-shift-${shift.shift.shift_date}.png`}
      render={render}
      withEarnings={withEarnings}
      testId="share-shift"
      onShared={onShared}
    />
  );
}
