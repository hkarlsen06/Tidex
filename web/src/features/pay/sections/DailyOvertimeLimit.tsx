import { useEffect, useState } from "react";
import { currentLanguage, t } from "@/i18n";
import { Collapse } from "@/ui/Collapse";
import { parseDecimal } from "@/ui/Field";
import { ToggleRow } from "@/ui/List";
import { DEFAULT_DAILY_THRESHOLD_HOURS } from "../model/overtime";
import { PaySettingsSection } from "../settings/PaySettingsSection";

const formatHours = (hours: number) => new Intl.NumberFormat(currentLanguage(), { maximumFractionDigits: 2, useGrouping: false }).format(hours);

/** The switch and hours field for overtime counted per day, under the weekly limit. Off removes the limit. */
export function DailyOvertimeLimit({ hours, onChange }: { hours: number | undefined; onChange: (hours: number | undefined) => void }) {
  // The field keeps the person's text while typing, which the draft can only hold as 0 when empty.
  const [text, setText] = useState(() => formatHours(hours ?? DEFAULT_DAILY_THRESHOLD_HOURS));
  useEffect(() => {
    if (hours === undefined) return;
    setText((current) => ((parseDecimal(current) ?? 0) === hours ? current : formatHours(hours)));
  }, [hours]);

  const setOn = (on: boolean) => {
    if (on) setText(formatHours(DEFAULT_DAILY_THRESHOLD_HOURS));
    onChange(on ? DEFAULT_DAILY_THRESHOLD_HOURS : undefined);
  };

  return (
    <PaySettingsSection footer={t("settings.pay.editor.overtime.dailyFooter")}>
      <ToggleRow title={t("settings.pay.editor.overtime.daily")} checked={hours !== undefined} onCheckedChange={setOn} />
      <Collapse open={hours !== undefined}>
        <div className="flex min-h-13 flex-wrap items-center justify-between gap-x-2 gap-y-1 px-4 py-1.5">
          {/* The row reads like the weekly one. The field's label tells screen readers which limit it is. */}
          <span className="text-body text-text" aria-hidden>
            {t("settings.pay.editor.overtime.after")}
          </span>
          <div className="ms-auto flex items-center gap-1.5">
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              aria-label={t("settings.pay.editor.overtime.dailyAfter")}
              data-testid="pay-settings.overtime-daily-threshold"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                const parsed = parseDecimal(e.target.value);
                onChange(parsed === null ? 0 : Math.round(parsed * 100) / 100);
              }}
              className="min-h-11 w-14 rounded-sm bg-surface-2 px-1.5 text-end text-body font-medium text-link tabular outline-hidden transition-[box-shadow] focus:shadow-[inset_0_0_0_2px_var(--tx-focus)]"
            />
            <span className="whitespace-nowrap text-subheadline text-text-2">{t("settings.pay.editor.overtime.hoursPerDay")}</span>
          </div>
        </div>
      </Collapse>
    </PaySettingsSection>
  );
}
