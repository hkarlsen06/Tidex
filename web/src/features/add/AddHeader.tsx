import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { Link, useLocation, useRouter } from "@tanstack/react-router";
import { Calendar1, CalendarClock, ChevronLeft, type LucideIcon, Repeat } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import { backStaysInApp } from "@/app/appHistory";
import { t } from "@/i18n";
import { cn } from "@/ui";
import { fade, spring } from "@/ui/motion";
import { type AddMode, MODES } from "./model";
import { MODE_WIDTH } from "./modes";

const MODE_ICONS: Record<AddMode, LucideIcon> = { single: Calendar1, events: CalendarClock, recurring: Repeat };

const MODE_LABELS = {
  single: () => t("addShift.modeSingle"),
  events: () => t("addShift.mode.events"),
  recurring: () => t("addShift.modeRecurring"),
} as const satisfies Record<AddMode, () => string>;

const shown = { opacity: 1, transition: fade.in };
const hidden = { opacity: 0, transition: fade.out };

/** ShiftModeToggle's toolbar style: an icon per mode, with the open mode's name beside its icon. */
function ModeToggle({ mode, onChange }: { mode: AddMode; onChange: (mode: AddMode) => void }) {
  const width = useReducedMotion() ? { duration: 0 } : spring.size;
  return (
    <SegmentedControl
      value={mode}
      onValueChange={(next) => next !== null && onChange(next as AddMode)}
      aria-label={t("tabs.add")}
      className="glass-floating flex h-11 max-w-full items-center rounded-full border-0 px-1"
    >
      {MODES.map((value) => {
        const Icon = MODE_ICONS[value];
        const label = MODE_LABELS[value]();
        return (
          <SegmentedControlItem
            key={value}
            value={value}
            aria-label={label}
            className="press-control flex h-full min-w-11 flex-initial items-center justify-center rounded-full px-2.5 text-text-2 hover:bg-text/5 hover:text-text focus-visible:-outline-offset-2 data-checked:text-link"
          >
            <Icon className="size-[18px] shrink-0" strokeWidth={2.2} aria-hidden />
            {/* The name opens beside its icon and the toggle widens with it, as the old one closes. */}
            <AnimatePresence initial={false}>
              {value === mode && (
                <motion.span
                  key="name"
                  className="overflow-hidden"
                  initial={{ width: 0, opacity: 0 }}
                  animate={{ width: "auto", opacity: 1, transition: { width, opacity: fade.in } }}
                  exit={{ width: 0, opacity: 0, transition: { width, opacity: fade.out } }}
                >
                  <span className="block truncate ps-1 text-subheadline font-semibold">{label}</span>
                </motion.span>
              )}
            </AnimatePresence>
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
      <h1 className="sr-only lg:label-inset-lg lg:not-sr-only lg:text-large-title lg:font-bold lg:tracking-tight">{t("tabs.add")}</h1>
      <Link
        to="/"
        aria-label={t("common.back")}
        onClick={(event) => {
          if (!goesBack) return;
          event.preventDefault();
          router.history.back();
        }}
        className="pressable glass-floating grid size-11 shrink-0 place-items-center rounded-full text-text md:hidden"
      >
        <ChevronLeft className="size-6 rtl:-scale-x-100" aria-hidden />
      </Link>
      <div className="ms-auto flex min-w-0 items-center gap-3">
        {/* They come and go as the screen learns whether there is a job to add to, so they fade instead of popping. */}
        <AnimatePresence initial={false}>
          {mode && onModeChange && (
            <motion.div key="modes" className="min-w-0" initial={hidden} animate={shown} exit={hidden}>
              <ModeToggle mode={mode} onChange={onModeChange} />
            </motion.div>
          )}
          {trailing && (
            <motion.div key="trailing" className="min-w-[10rem]" initial={hidden} animate={shown} exit={hidden}>
              {trailing}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </header>
  );
}
