import { Pencil, Trash2 } from "lucide-react";
import { t } from "@/i18n";
import { Button } from "@/ui/Button";
import { isBaseline, type WageTimelineEntry } from "../model/timeline";
import { PaySheet } from "../PaySheet";
import { PaySettingsSection } from "./PaySettingsSection";
import { paySettingsSummary } from "./PaySettingsSummary";
import { PaySettingsSummaryRow } from "./PaySettingsSummaryRow";

export type WageEntryDetailSheetProps = {
  open: boolean;
  entry: WageTimelineEntry;
  currency: string;
  /** Shifts whose wage or tax settings come from this entry. */
  shiftCount: number;
  onCorrect: () => void;
  /** The caller asks for confirmation. */
  onDelete: () => void;
  /** The delete is on its way; the sheet stays until it ends. */
  deleting: boolean;
  onClose: () => void;
};

/** One history entry's period, changes and settings, with the actions to correct or delete it (WageEntryDetailSheet.swift). */
export function WageEntryDetailSheet({ open, entry, currency, shiftCount, onCorrect, onDelete, deleting, onClose }: WageEntryDetailSheetProps) {
  const summary = paySettingsSummary(currency);
  const { snapshot } = entry;
  const baseline = isBaseline(snapshot);
  return (
    <PaySheet open={open} onOpenChange={(next) => !next && onClose()} title={entry.title} dismissible={!deleting}>
      <div className="flex flex-col gap-6 pt-2">
        <PaySettingsSection>
          <PaySettingsSummaryRow title={t("settings.pay.entry.period")} value={entry.dateRange} />
          <PaySettingsSummaryRow title={t("settings.pay.entry.shifts")} value={t("common.shiftCount", shiftCount)} />
        </PaySettingsSection>

        {entry.changes.length > 0 && (
          <PaySettingsSection title={t("settings.pay.entry.changes")}>
            {entry.changes.map((change, index) => (
              <p key={index} className="flex min-h-11 items-center px-4 py-3 text-body text-text tabular-nums">
                {change.description}
              </p>
            ))}
          </PaySettingsSection>
        )}

        <PaySettingsSection title={t("settings.pay.entry.settings")}>
          <PaySettingsSummaryRow title={t("settings.pay.review.hourlyWage")} value={summary.hourlyWage(snapshot)} subtitle={summary.wageSource(snapshot)} />
          <PaySettingsSummaryRow title={t("settings.pay.editor.supplementsTitle")} value={summary.supplements(snapshot)} />
          <PaySettingsSummaryRow title={t("settings.pay.editor.overtime.title")} value={summary.overtime(snapshot)} />
          <PaySettingsSummaryRow title={t("settings.pay.editor.taxTitle")} value={summary.tax(snapshot)} />
          <PaySettingsSummaryRow title={t("settings.pay.editor.breakTitle")} value={summary.breaks(snapshot)} />
        </PaySettingsSection>

        <div className="flex flex-col gap-2">
          <Button variant="secondary" block onClick={onCorrect} disabled={deleting} data-testid="pay-history.entry.correct">
            <Pencil className="size-4" aria-hidden />
            {baseline ? t("settings.pay.entry.editStartingPay") : t("settings.pay.entry.correct")}
          </Button>
          {!baseline && (
            <Button variant="plain" block className="text-danger" onClick={onDelete} loading={deleting} data-testid="pay-history.entry.delete">
              <Trash2 className="size-4" aria-hidden />
              {t("settings.pay.editor.delete")}
            </Button>
          )}
          <p className="px-4 text-footnote text-text-2">{t("settings.pay.editor.editImpact")}</p>
        </div>
      </div>
    </PaySheet>
  );
}
