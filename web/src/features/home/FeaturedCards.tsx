import { type PricedShift, shiftGrossPay, shiftNetPay } from "@payroll";
import { Link } from "@tanstack/react-router";
import { Calendar, Clock, Plus, Star } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import type { EventRow } from "@/data/reads";
import { currentLocale, t } from "@/i18n";
import { buttonClass, cn, Money } from "@/ui";
import { CountdownBadge, DateLine, FEATURED_SLOT, PlaceholderBar, ProgressBar, ShiftCardLayout } from "./CardParts";
import { formatDate } from "@/features/shifts/dates";
import type { CarriedShift } from "@/features/onboarding/storage";
import { dayMonth, timeRange } from "./format";

export type ShiftFooter =
  | { kind: "best" }
  | { kind: "countdown"; text: string; status: "active" | "upcoming" | "past"; finalSeconds?: number | null };

/** The amount a shift card shows: net when its snapshot taxes it. */
export const shiftDisplayAmount = (shift: PricedShift) => (shift.taxEnabled ? shiftNetPay(shift) : shiftGrossPay(shift));

/** Three dots that pulse after a running shift's end time (LiveTypingDots). */
function LiveDots() {
  const reduce = useReducedMotion();
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (reduce) return;
    const delays = [170, 170, 170, 520];
    const timer = window.setTimeout(() => setStep((s) => (s + 1) % 4), delays[step]);
    return () => window.clearTimeout(timer);
  }, [step, reduce]);
  return (
    <span aria-hidden className="ms-px inline-flex w-3.5 items-center gap-0.5">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="size-[3px] rounded-full bg-text-3 transition-[opacity,transform] duration-200 ease-in-out"
          style={reduce ? undefined : { opacity: step === i ? 1 : 0.35, transform: `scale(${step === i ? 1 : 0.55})` }}
        />
      ))}
    </span>
  );
}

/**
 * One shift (FeaturedShiftCard): date, times, pay, and a countdown or "Best shift". A running
 * shift draws a progress bar and live dots; `highlight` is the celebration's "+" in blue.
 */
export function FeaturedShiftCard({
  shift,
  currency,
  footer,
  progress = null,
  endSkeleton = false,
  highlight = false,
  onClick,
  label,
}: {
  shift: PricedShift;
  currency: string;
  footer: ShiftFooter | null;
  progress?: number | null;
  endSkeleton?: boolean;
  highlight?: boolean;
  onClick?: () => void;
  /** Accessible name when the card is a button. */
  label?: string;
}) {
  const live = progress !== null && progress >= 0 && progress <= 100;
  const times = endSkeleton ? (
    <span className="flex items-center gap-1" dir="ltr">
      {shift.shift.start_time.slice(0, 5)}
      <span className="text-text-3">-</span>
      <PlaceholderBar width={38} height={12} className="opacity-[0.22]" />
    </span>
  ) : (
    <span dir="ltr">{timeRange(shift.shift.start_time, shift.shift.end_time)}</span>
  );
  const content = (
    <ShiftCardLayout
      leadingTop={<DateLine date={shift.shift.shift_date} />}
      leadingBottom={
        <span className="flex items-center gap-1 text-subheadline text-text">
          <Clock className="size-4 shrink-0 text-text-3" aria-hidden />
          {times}
          {live && !endSkeleton && <LiveDots />}
        </span>
      }
      trailingTop={
        <span className={cn("flex items-baseline text-title3 font-semibold", highlight ? "text-link" : "text-text")}>
          {highlight && <span aria-hidden>+</span>}
          <Money amount={shiftDisplayAmount(shift)} currency={currency} />
        </span>
      }
      trailingBottom={
        footer?.kind === "best" ? (
          <span className="flex items-center gap-1.5 text-subheadline font-medium text-text-2">
            <Star className="size-4 fill-current" aria-hidden />
            {t("dashboard.bestShift")}
          </span>
        ) : footer ? (
          <CountdownBadge text={footer.text} status={footer.status} finalSeconds={footer.finalSeconds} />
        ) : undefined
      }
    />
  );
  const body = (
    <>
      {content}
      {live && <ProgressBar value={progress!} />}
    </>
  );
  if (!onClick) return <div className="relative rounded-card">{body}</div>;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="pressable relative block w-full rounded-card text-start focus-visible:-outline-offset-2"
    >
      {body}
    </button>
  );
}

/** A featured event (EventRowCard) with "All day" or its countdown below. */
export function FeaturedEventCard({
  event,
  coveredDate,
  footer,
  onClick,
}: {
  event: EventRow;
  coveredDate: string;
  footer: ShiftFooter | null;
  onClick?: () => void;
}) {
  const continuing = coveredDate !== event.start_date;
  const subtitle = event.is_all_day
    ? t("addShift.event.allDay")
    : `${event.start_time?.slice(0, 5) ?? "--:--"}–${event.end_time?.slice(0, 5) ?? "--:--"}`;
  const range = event.is_all_day
    ? event.start_date === event.end_date
      ? dayMonth(event.start_date)
      : `${dayMonth(event.start_date)} – ${dayMonth(event.end_date)}`
    : dayMonth(event.start_date);
  const Icon = event.is_all_day ? Calendar : Clock;
  const card = (
    <ShiftCardLayout
      leadingTop={<DateLine date={coveredDate} />}
      leadingBottom={
        <span className="flex min-w-0 items-center gap-1 text-subheadline text-text">
          <Icon className="size-3.5 shrink-0 text-text-3" aria-hidden />
          <span className="truncate" dir="ltr">
            {subtitle}
          </span>
        </span>
      }
      trailingTop={<span className="line-clamp-2 max-w-[170px] text-end text-title3 font-semibold tracking-tight text-text">{event.note}</span>}
      trailingBottom={continuing ? <span className="max-w-[170px] truncate text-caption2 text-text-3">{range}</span> : undefined}
    />
  );
  return (
    <div className="flex flex-col items-center gap-3">
      {onClick ? (
        <button type="button" onClick={onClick} className="pressable block w-full rounded-card text-start">
          {card}
        </button>
      ) : (
        <div className="w-full">{card}</div>
      )}
      <div className="flex h-5 items-center">
        {event.is_all_day ? (
          <span className="flex items-center gap-1.5 text-subheadline font-medium text-text-2">
            <Calendar className="size-3.5" aria-hidden />
            {t("addShift.event.allDay")}
          </span>
        ) : footer?.kind === "countdown" ? (
          <CountdownBadge text={footer.text} status={footer.status} finalSeconds={footer.finalSeconds} />
        ) : (
          <PlaceholderBar width={80} height={14} strong />
        )}
      </div>
    </div>
  );
}

/**
 * The ghost of a shift card with "Add Shift" over it, for a month without shifts
 * (EmptyShiftCard). The whole card opens Add.
 */
export function EmptyShiftCard({ loading = false }: { loading?: boolean }) {
  const ghost = (
    <ShiftCardLayout
      leadingTop={<PlaceholderBar width={140} height={20} strong className="rounded-[5px]" />}
      leadingBottom={<PlaceholderBar width={100} height={17} />}
      trailingTop={<PlaceholderBar width={96} height={24} strong className="rounded-xs" />}
      trailingBottom={<PlaceholderBar width={100} height={17} />}
    />
  );
  if (loading) {
    return (
      <div aria-hidden className={FEATURED_SLOT}>
        {ghost}
      </div>
    );
  }
  return (
    <div className={FEATURED_SLOT}>
      <Link to="/add" className="group relative block rounded-card focus-visible:-outline-offset-2">
        <div aria-hidden className="opacity-35">
          {ghost}
        </div>
        <span className="absolute inset-0 grid place-items-center">
          {/* The whole card is the link, so a press anywhere on it sinks the button, as Button does. The ring cuts the ghost like iOS's mask. */}
          <span className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-brand px-6 text-subheadline font-semibold text-on-brand shadow-[0_0_0_8px_var(--tx-background)] transition-[scale,opacity] duration-200 ease-spring group-active:scale-[0.97] group-active:opacity-90 group-active:duration-100 group-active:ease-out motion-reduce:group-active:scale-100">
            <Plus className="size-4" strokeWidth={2.5} aria-hidden />
            {t("dashboard.addShiftButton")}
          </span>
        </span>
      </Link>
    </div>
  );
}

/** "Wed 12 Nov 16:00–21:00", one date per carried shift. */
function describeCarried(shift: CarriedShift): string {
  const dates = shift.dates.map((date) => formatDate(date, { weekday: "short", day: "numeric", month: "short" }));
  return `${new Intl.ListFormat(currentLocale(), { type: "conjunction" }).format(dates)} ${timeRange(shift.startTime, shift.endTime)}`;
}

/**
 * For someone with no shifts at all (FirstShiftPrompt). Home passes the shift built before
 * sign-in while it is still unsaved, and the button then carries it into Add.
 */
export function FirstShiftPrompt({ carried = null, onAdd }: { carried?: CarriedShift | null; onAdd?: () => void }) {
  return (
    <div className={cn(FEATURED_SLOT, "flex flex-col items-start gap-3 py-2")}>
      <div>
        <h2 className="text-headline font-semibold text-text">{t("firstShift.prompt.title")}</h2>
        <p className="mt-1 text-subheadline text-text-2">{carried ? t("dashboard.firstShift.carriedMessage", describeCarried(carried)) : t("firstShift.prompt.message")}</p>
      </div>
      <Link to="/add" onClick={onAdd} className={buttonClass("primary", { block: true })}>
        {carried ? t("dashboard.firstShift.carriedButton") : t("shifts.empty.addShift")}
      </Link>
    </div>
  );
}
