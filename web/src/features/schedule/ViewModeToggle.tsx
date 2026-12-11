import { CalendarDays, CircleAlert, List } from "lucide-react";
import { roundControl } from "@/features/month/MonthPager";
import { t } from "@/i18n";
import { cn } from "@/ui";
import type { ViewMode } from "./prefs";

/** The round button before the month pill that swaps the calendar and the list (viewModeToggleButton). A month with a conflict turns it warning-coloured and badges it. */
export function ViewModeToggle({ view, hasConflict, disabled, onToggle }: { view: ViewMode; hasConflict: boolean; disabled: boolean; onToggle: () => void }) {
  // Both icons stay, stacked, so one turns into the other instead of swapping in a frame.
  const icon = (shown: boolean) =>
    cn("col-start-1 row-start-1 size-6 transition-[opacity,scale,rotate]", shown ? "duration-250 ease-spring" : "scale-50 -rotate-90 opacity-0 duration-150 ease-in");
  return (
    <button
      type="button"
      aria-label={[view === "calendar" ? t("shifts.viewMode.showList") : t("shifts.viewMode.showCalendar"), hasConflict && t("shifts.accessibility.conflict")].filter(Boolean).join(", ")}
      data-conflict={hasConflict || undefined}
      disabled={disabled}
      onClick={onToggle}
      className={cn(roundControl, "relative disabled:opacity-40", hasConflict ? "text-warning" : "text-text")}
    >
      <span className="grid" aria-hidden>
        <List className={icon(view === "calendar")} />
        <CalendarDays className={icon(view !== "calendar")} />
      </span>
      {hasConflict && <CircleAlert className="absolute end-1.5 top-1.5 size-3 fill-warning text-surface" aria-hidden />}
    </button>
  );
}
