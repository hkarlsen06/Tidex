import { motion, useReducedMotion } from "motion/react";
import { type ReactNode, useEffect, useRef } from "react";
import { cn, JobBadge } from "@/ui";
import { TEXT_SIZE, withDefaults } from "@/ui/cn";
import { useFirstFit } from "@/ui/useFirstFit";
import { fade } from "@/ui/motion";
import { dateParts } from "./format";

// Pieces the Home cards share (ShiftCardContentLayout, PlaceholderBar, ShiftCountdownBadge).

/**
 * Slot heights that hold every card a slot can show, so the centred column keeps its place when
 * the month changes. iOS fixes the slots at 89 and 118 pt and lets the taller cards spill over:
 * a payout card with its received pill (94 px) and the event and empty cards with their footer
 * row (121 px).
 */
export const PAYOUT_SLOT = "min-h-[5.875rem]";
export const FEATURED_SLOT = "min-h-[7.5625rem]";

/**
 * Fades its content in when `id` changes, such as a card part that turns into a placeholder in a
 * month without shifts. The old content goes at once, so nothing doubles up for a frame. Content
 * that only updates keeps its `id`, and nothing fades on the first render.
 */
export function FadeKey({ id, inline = false, className, children }: { id: string; inline?: boolean; className?: string; children: ReactNode }) {
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
  }, []);
  const Box = inline ? motion.span : motion.div;
  return (
    <Box key={id} className={className} initial={mounted.current ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={fade.in}>
      {children}
    </Box>
  );
}

/**
 * Keep the title and amount on one baseline. A long countdown can wrap under the amount.
 * Without a countdown, the amount centres against both rows.
 */
export function ShiftCardLayout({
  leadingTop,
  leadingBottom,
  trailingTop,
  trailingBottom,
}: {
  leadingTop: ReactNode;
  leadingBottom: ReactNode;
  trailingTop: ReactNode;
  trailingBottom?: ReactNode;
}) {
  const row = "grid grid-cols-[minmax(0,1fr)_fit-content(52%)] gap-x-2.5";
  const trailing = "flex min-w-0 justify-end text-end text-balance wrap-anywhere [&>*]:min-w-0";
  return (
    <div className="grid min-h-[5.5625rem] content-center gap-y-1 py-3.5">
      <div className={cn(row, trailingBottom ? "items-baseline" : "items-center")}>
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex min-w-0">{leadingTop}</div>
          {!trailingBottom && <div className="flex min-w-0">{leadingBottom}</div>}
        </div>
        <div className={trailing}>{trailingTop}</div>
      </div>
      {trailingBottom && (
        <div className={cn(row, "items-center")}>
          <div className="flex min-w-0">{leadingBottom}</div>
          <div className={trailing}>{trailingBottom}</div>
        </div>
      )}
    </div>
  );
}

/** A muted bar standing in for text while there is nothing to show. */
export function PlaceholderBar({ width, height, strong, className }: { width: number; height: number; strong?: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block max-w-full rounded-xxs bg-text-3", strong ? "opacity-30" : "opacity-20", className)}
      style={{ width, height }}
    />
  );
}

/** "Friday · 4 Dec". */
export function DateLine({ date, muted = false }: { date: string; muted?: boolean }) {
  const { weekday, shortWeekday, dayMonth } = dateParts(date);
  const box = useRef<HTMLTimeElement>(null);
  const meter = useRef<HTMLSpanElement>(null);
  const labels = [weekday, shortWeekday, ""];
  const fit = useFirstFit(box, meter, weekday + dayMonth);
  const line = (day: string) => (
    <span className="flex w-max items-baseline gap-1">
      {day && <>{day}<span aria-hidden className="text-text-3">·</span></>}
      <span className="text-text-3">{dayMonth}</span>
    </span>
  );
  return (
    <time ref={box} dateTime={date} className={cn("relative min-w-0 flex-1 overflow-clip font-medium whitespace-nowrap", muted ? "text-subheadline text-text-2" : "text-body text-text")}>
      {line(labels[fit]!)}
      <span ref={meter} aria-hidden className="invisible absolute start-0 top-0">
        {labels.map((day, i) => <span key={i} className="block w-max">{line(day)}</span>)}
      </span>
    </time>
  );
}

/** A job name on its colour, blue when it has none (WorkplaceNameText). */
export function WorkplaceName({ name, color, className }: { name: string; color: string | null | undefined; className?: string }) {
  return (
    <JobBadge
      color={color ?? "#2563EB"}
      className={withDefaults("max-w-full truncate py-px text-body font-medium", className, [TEXT_SIZE, /^max-w-/, /^py-/, /^(truncate|whitespace-)/])}
    >
      {name}
    </JobBadge>
  );
}

/** The elapsed part of a shift or pay period. Keep a track under it so a short bar has a visible end. */
export function ProgressBar({ value }: { value: number }) {
  const reduce = useReducedMotion();
  return (
    <span aria-hidden className={cn("pointer-events-none absolute inset-x-0 bottom-0 h-[3px] overflow-hidden rounded-full transition-colors", value > 0 && "bg-brand/12")}>
      <motion.span
        className="block h-full origin-left rounded-full bg-brand rtl:origin-right"
        initial={{ scaleX: 0 }}
        animate={{ scaleX: Math.min(Math.max(value, 0), 100) / 100 }}
        transition={reduce ? { duration: 0 } : { duration: 1, ease: "linear" }}
      />
    </span>
  );
}

const badgeTones = {
  active: "bg-success/15 text-success",
  upcoming: "bg-brand/15 text-link",
  past: "bg-text-3/15 text-text-2",
} as const;

/** The countdown pill; in a running shift's last minute it shows the seconds alone. */
export function CountdownBadge({
  text,
  status,
  finalSeconds,
}: {
  text: string;
  status: keyof typeof badgeTones;
  finalSeconds?: number | null;
}) {
  if (status === "active" && finalSeconds) {
    return (
      <span className="min-w-10 rounded-sm bg-success/15 px-2 py-1 text-center text-body font-medium tabular-nums text-success">
        {finalSeconds}
      </span>
    );
  }
  return <span className={cn("rounded-sm px-2 py-1 text-caption font-medium tabular-nums", badgeTones[status])}>{text}</span>;
}
