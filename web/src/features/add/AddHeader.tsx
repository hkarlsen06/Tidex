import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { Link, useLocation, useRouter } from "@tanstack/react-router";
import { Calendar1, CalendarClock, ChevronLeft, type LucideIcon, Repeat } from "lucide-react";
import type { ReactNode } from "react";
import { backStaysInApp } from "@/app/appHistory";
import { t } from "@/i18n";
import { cn } from "@/ui";
import { type AddMode, MODES } from "./model";
import { MODE_WIDTH } from "./modes";

const MODE_ICONS: Record<AddMode, LucideIcon> = { single: Calendar1, events: CalendarClock, recurring: Repeat };

const MODE_LABELS = {
  single: () => t("addShift.modeSingle"),
  events: () => t("addShift.mode.events"),
  recurring: () => t("addShift.modeRecurring"),
} as const satisfies Record<AddMode, () => string>;

/** ShiftModeToggle's toolbar style: an icon per mode, with the open mode's name beside its icon. */
function ModeToggle({ mode, onChange }: { mode: AddMode; onChange: (mode: AddMode) => void }) {
  return (
    <SegmentedControl
      value={mode}
      onValueChange={(next) => next !== null && onChange(next as AddMode)}
      aria-label={t("tabs.add")}
      className="glass-floating flex h-11 shrink-0 items-center rounded-full border-0 px-1"
    >
      {MODES.map((value) => {
        const Icon = MODE_ICONS[value];
        const label = MODE_LABELS[value]();
        return (
          <SegmentedControlItem
            key={value}
            value={value}
            aria-label={label}
            className="flex h-full min-w-11 flex-none items-center justify-center gap-1 rounded-full px-2.5 text-text-2 focus-visible:outline-offset-[-2px] data-checked:text-link"
          >
            <Icon className="size-[18px] shrink-0" strokeWidth={2.2} aria-hidden />
            {value === mode && <span className="text-subheadline font-semibold whitespace-nowrap">{label}</span>}
          </SegmentedControlItem>
        );
      })}
    </SegmentedControl>
  );
}

/**
 * Add's navigation bar, as on iOS: Back, then the mode toggle at the end. Back returns to the screen
 * Add was opened from, or Home when there is none. The sidebar is the way back from 768 px, so Back
 * shows on phones only. `trailing` goes after the toggle.
 */
export function AddHeader({ mode, onModeChange, trailing }: { mode?: AddMode; onModeChange?: (mode: AddMode) => void; trailing?: ReactNode }) {
  const router = useRouter();
  const goesBack = useLocation({ select: (location) => backStaysInApp(location.state.__TSR_index ?? 0) });
  return (
    <header className={cn(MODE_WIDTH, "flex min-h-11 items-center gap-2 pt-4 pb-3")}>
      <h1 className="sr-only">{t("tabs.add")}</h1>
      <Link
        to="/"
        aria-label={t("common.back")}
        onClick={(event) => {
          if (!goesBack) return;
          event.preventDefault();
          router.history.back();
        }}
        className="glass-floating grid size-11 shrink-0 place-items-center rounded-full text-text md:hidden"
      >
        <ChevronLeft className="size-6 rtl:-scale-x-100" aria-hidden />
      </Link>
      <div className="ms-auto flex items-center gap-3">
        {mode && onModeChange && <ModeToggle mode={mode} onChange={onModeChange} />}
        {trailing}
      </div>
    </header>
  );
}
