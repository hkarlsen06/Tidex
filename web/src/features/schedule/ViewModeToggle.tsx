import { CalendarDays, CircleAlert, List } from "lucide-react";
import { roundControl } from "@/features/month/MonthPager";
import { t } from "@/i18n";
import { cn } from "@/ui";
import type { ViewMode } from "./prefs";

/** The round button before the month pill that swaps the calendar and the list (viewModeToggleButton). A month with a conflict turns it warning-coloured and badges it. */
export function ViewModeToggle({ view, hasConflict, disabled, onToggle }: { view: ViewMode; hasConflict: boolean; disabled: boolean; onToggle: () => void }) {
  const Icon = view === "calendar" ? List : CalendarDays;
  return (
    <button
      type="button"
      aria-label={[view === "calendar" ? t("shifts.viewMode.showList") : t("shifts.viewMode.showCalendar"), hasConflict && t("shifts.accessibility.conflict")].filter(Boolean).join(", ")}
      data-conflict={hasConflict || undefined}
      disabled={disabled}
      onClick={onToggle}
      className={cn(roundControl, "relative disabled:opacity-40", hasConflict ? "text-warning" : "text-text")}
    >
      <Icon className="size-6" aria-hidden />
      {hasConflict && <CircleAlert className="absolute end-1.5 top-1.5 size-3 fill-warning text-surface" aria-hidden />}
    </button>
  );
}
