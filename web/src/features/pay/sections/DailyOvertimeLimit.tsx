import { useEffect, useState } from "react";
import { currentLanguage, t } from "@/i18n";
import { Collapse } from "@/ui/Collapse";
import { parseDecimal } from "@/ui/Field";
import { ToggleRow } from "@/ui/List";
import { useLast } from "@/ui/useLast";
import { DEFAULT_DAILY_THRESHOLD_HOURS } from "../model/overtime";
import { PaySettingsSection } from "../settings/PaySettingsSection";

export const formatHours = (hours: number) => new Intl.NumberFormat(currentLanguage(), { maximumFractionDigits: 2, useGrouping: false }).format(hours);

/** "After [40] hours per week": the hours an overtime limit starts at. `label` tells screen readers which limit it is. */
export function HoursRow({ hours, onChange, label, unit, testId }: { hours: number; onChange: (hours: number) => void; label: string; unit: string; testId?: string }) {
  // The field keeps the person's text while typing, which the draft can only hold as 0 when empty.
  const [text, setText] = useState(() => formatHours(hours));
  useEffect(() => {
    setText((current) => ((parseDecimal(current) ?? 0) === hours ? current : formatHours(hours)));
  }, [hours]);
  return (
    <div className="flex min-h-13 flex-wrap items-center justify-between gap-x-2 gap-y-1 px-4 py-1.5">
      <span className="text-body text-text" aria-hidden>
        {t("settings.pay.editor.overtime.after")}
      </span>
      <div className="ms-auto flex items-center gap-1.5">
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          aria-label={label}
          data-testid={testId}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            const parsed = parseDecimal(e.target.value);
            onChange(parsed === null ? 0 : Math.round(parsed * 100) / 100);
          }}
          className="min-h-11 w-14 rounded-sm bg-surface-2 px-1.5 text-end text-body font-medium text-link tabular-nums outline-hidden transition-[box-shadow] focus:shadow-[inset_0_0_0_2px_var(--tx-focus)]"
        />
        <span className="whitespace-nowrap text-subheadline text-text-2">{unit}</span>
      </div>
    </div>
  );
}

/** The switch and hours field for overtime counted per day, under the weekly limit. Off removes the limit. */
export function DailyOvertimeLimit({ hours, onChange }: { hours: number | undefined; onChange: (hours: number | undefined) => void }) {
  // The row keeps its number while it closes.
  const shown = useLast(hours) ?? DEFAULT_DAILY_THRESHOLD_HOURS;
  return (
    <PaySettingsSection footer={t("settings.pay.editor.overtime.dailyFooter")}>
      <ToggleRow
        title={t("settings.pay.editor.overtime.daily")}
        checked={hours !== undefined}
        onCheckedChange={(on) => onChange(on ? DEFAULT_DAILY_THRESHOLD_HOURS : undefined)}
      />
      <Collapse open={hours !== undefined}>
        <HoursRow
          hours={shown}
          onChange={onChange}
          label={t("settings.pay.editor.overtime.dailyAfter")}
          unit={t("settings.pay.editor.overtime.hoursPerDay")}
          testId="pay-settings.overtime-daily-threshold"
        />
      </Collapse>
    </PaySettingsSection>
  );
}
