import { useState } from "react";
import { t } from "@/i18n";
import { Button, ErrorBanner, ListRow, Sheet } from "@/ui";
import {
  createPaydayDraft,
  fixedStretch,
  paydayHasChanges,
  paydayEdit,
  type PaydayEdit,
  paydayPayoutGaps,
} from "../model/payout";
import type { PaydayTimeline, PaydayTimelineChange, PayPeriods } from "../model/schedule";
import { useOpenGeneration } from "../sections/controls";
import { PaySettingsSection } from "../settings/PaySettingsSection";
import { DayOfMonthGrid } from "./DayOfMonthGrid";
import { formatRange } from "./format";
import { PayoutGapPreview } from "./PayoutGapPreview";

export type PaydayCorrectionSheetProps = {
  open: boolean;
  timeline: PaydayTimeline;
  periods: PayPeriods;
  correcting: PaydayTimelineChange;
  today: string;
  saveError: string | null;
  /** Resolves true when the save went through; the caller then closes the sheet. */
  onSave: (edit: PaydayEdit) => Promise<boolean>;
  onCancel: () => void;
};

/** Corrects the payday of a saved payday change for every pay period it covers (PaydayCorrectionSheet.swift). */
export function PaydayCorrectionSheet(props: PaydayCorrectionSheetProps) {
  const generation = useOpenGeneration(props.open);
  return <Correction key={generation} {...props} />;
}

function Correction({ open, timeline, periods, correcting, today, saveError, onSave, onCancel }: PaydayCorrectionSheetProps) {
  const [draft, setDraft] = useState(() => createPaydayDraft(timeline, periods, today, correcting));
  const [saving, setSaving] = useState(false);
  const stretch = fixedStretch(draft);
  const changed = paydayHasChanges(draft);

  const save = async () => {
    if (!changed || saving) return;
    setSaving(true);
    if (!(await onSave(paydayEdit(draft)))) setSaving(false);
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && !saving && onCancel()}
      title={t("settings.pay.payday.detailTitle")}
      dismissible={!saving}
      hideClose
      footer={
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={onCancel} disabled={saving}>
            {t("common.cancel")}
          </Button>
          <Button className="flex-1" onClick={save} disabled={!changed} loading={saving}>
            {t("common.save")}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-6 pt-2">
        <PaySettingsSection>
          <ListRow title={t("settings.pay.entry.period")} value={formatRange(stretch.from, stretch.through)} />
        </PaySettingsSection>
        <PaySettingsSection title={t("settings.pay.payday.correctDay")} footer={t("settings.pay.payday.fixHelp")}>
          <DayOfMonthGrid
            value={draft.newDay}
            onChange={(newDay) => setDraft({ ...draft, newDay })}
            aria-label={t("settings.pay.payday.correctDay")}
          />
        </PaySettingsSection>
        {paydayPayoutGaps(draft).map((gap) => (
          <PayoutGapPreview key={gap.month} gap={gap} today={today} />
        ))}
        {saveError && <ErrorBanner>{saveError}</ErrorBanner>}
      </div>
    </Sheet>
  );
}
