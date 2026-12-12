import { t } from "@/i18n";
import { SegmentedControl } from "@/ui";
import type { CellMode } from "./prefs";

export function CellModeSwitch({ cellMode, onCellMode }: { cellMode: CellMode; onCellMode: (mode: CellMode) => void }) {
  return (
    <SegmentedControl
      value={cellMode}
      onValueChange={onCellMode}
      aria-label={t("shifts.calendar.toggle.hours")}
      options={[
        { value: "hours", label: t("shifts.calendar.toggle.hours") },
        { value: "money", label: t("shifts.calendar.toggle.earnings") },
      ]}
    />
  );
}
