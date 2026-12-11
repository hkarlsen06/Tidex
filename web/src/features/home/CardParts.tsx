import { motion, useReducedMotion } from "motion/react";
import { type ReactNode, useEffect, useRef } from "react";
import { cn, JobBadge } from "@/ui";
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
 * Two rows: a leading column and a trailing column that keeps its width. Without trailing
 * bottom content the amount centres against the leading column.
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
  return (
    <div className="flex min-h-[5.5625rem] items-stretch gap-2 py-4">
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1">
        <div className="flex min-w-0 items-baseline">{leadingTop}</div>
        <div className="flex min-w-0 items-center">{leadingBottom}</div>
      </div>
      <div className={cn("flex shrink-0 flex-col items-end gap-1", trailingBottom ? "justify-center" : "justify-center")}>
        <div className="flex items-baseline">{trailingTop}</div>
        {trailingBottom && <div className="flex items-center">{trailingBottom}</div>}
      </div>
    </div>
  );
}

/** A muted bar standing in for text while there is nothing to show. */
export function PlaceholderBar({ width, height, strong, className }: { width: number; height: number; strong?: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block rounded-xxs bg-text-3", strong ? "opacity-30" : "opacity-20", className)}
      style={{ width, height }}
    />
  );
}

/** "Friday · 4 Dec". */
export function DateLine({ date, className }: { date: string; className?: string }) {
  const { weekday, dayMonth } = dateParts(date);
  return (
    <span className={cn("flex min-w-0 items-baseline gap-1 text-body font-medium", className)}>
      <span className="truncate text-text">{weekday}</span>
      <span aria-hidden className="text-text-3">·</span>
      <span className="shrink-0 text-text-3">{dayMonth}</span>
    </span>
  );
}

/** A job name on its colour, blue when it has none (WorkplaceNameText). */
export function WorkplaceName({ name, color, className }: { name: string; color: string | null | undefined; className?: string }) {
  return (
    <JobBadge color={color ?? "#2563EB"} className={cn("truncate px-2 py-px text-body font-medium", className)}>
      {name}
    </JobBadge>
  );
}

/** The 3 px bar along a card's bottom edge, gliding linearly to its value. The flat cards leave it unclipped, so it starts square on the text line. */
export function ProgressBar({ value }: { value: number }) {
  const reduce = useReducedMotion();
  return (
    <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] overflow-hidden">
      <motion.span
        className="block h-full bg-brand"
        initial={{ width: 0 }}
        animate={{ width: `${Math.min(Math.max(value, 0), 100)}%` }}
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
