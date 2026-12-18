import { AlertTriangle, Clock, Repeat } from "lucide-react";
import type { ReactNode } from "react";
import type { EventRow, JobRow } from "@/data/reads";
import { currentLocale, t } from "@/i18n";
import { formatDate } from "@/features/shifts/dates";
import { formatClock, formatEndClock, formatTimeRange } from "@/features/shifts/format";
import { type PricedShift, shiftGrossPay, shiftNetPay } from "@/features/shifts/pricing";
import { shiftTaxAmount } from "@payroll";
import { cn, formatAmount, formatMoney, JOB_BADGE_FALLBACK, JobBadge, parseJobColor } from "@/ui";

// The colour is a variable, so the actions that cover the card's end on hover can take it. A press on
// the main button sinks the whole card, as iOS's ScaleButtonStyle does; one on an action leaves it.
const card =
  "relative flex w-full items-stretch rounded-card bg-(--row-bg) text-start shadow-subtle transition-[scale,background-color,border-color] duration-250 ease-spring has-[>button:active]:scale-[0.98] has-[>button:active]:duration-100 has-[>button:active]:ease-out motion-reduce:has-[>button:active]:scale-100";
const plainTone = "[--row-bg:var(--color-surface)] hover:[--row-bg:color-mix(in_srgb,var(--color-surface-2)_60%,var(--color-surface))]";
// The warning tint as a solid colour, the same as bg-warning/10 over the page.
const conflictTone =
  "border-warning/50 [--tx-text-3:var(--tx-text-2)] [--row-bg:color-mix(in_srgb,var(--color-warning)_10%,var(--color-background))] hover:border-warning/80 hover:[--row-bg:color-mix(in_srgb,var(--color-warning)_10%,var(--color-surface))]";
// Two columns: date and time on the left, amount and the line under it on the right. Neither column
// shrinks below its unbreakable content (the time, the one-line amount), so the Today chip and the
// right-hand label wrap instead of covering anything.
const shiftButton = "grid min-h-[4.25rem] min-w-0 flex-1 grid-cols-[auto_minmax(auto,1fr)] items-center gap-x-3 gap-y-1 rounded-card px-4 py-2.5 text-start focus-visible:outline-2 focus-visible:outline-offset-2";
const mainButton = "flex min-h-[4.25rem] min-w-0 flex-1 items-center justify-between gap-3 rounded-card px-4 py-2.5 text-start focus-visible:outline-2 focus-visible:outline-offset-2";

export type ShiftRowFlags = {
  today: boolean;
  conflict: boolean;
  excluded: boolean;
  showJob: boolean;
  job: JobRow | undefined;
  currency: string;
  note: string | null;
};

/** The date column of a row: "Wed · 4 Dec" with a Today chip. */
function DateLine({ date, today }: { date: string; today: boolean }) {
  return (
    <span className="tabular flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-body font-medium">
      <span className="text-text">{formatDate(date, { weekday: "short" })}</span>
      <span aria-hidden className="text-text-3">·</span>
      <span className="text-text-3">{formatDate(date, { day: "numeric", month: "short" })}</span>
      {today && <span className="rounded-full bg-brand/10 px-2 py-0.5 text-caption2 font-medium text-link">{t("common.today")}</span>}
    </span>
  );
}

function rowLabel(shift: PricedShift, flags: ShiftRowFlags): string {
  const date = formatDate(shift.shift.shift_date, { weekday: "long", day: "numeric", month: "long" });
  const parts = [
    date,
    ...(flags.today ? [t("common.today")] : []),
    t("calendar.accessibility.timeRange", formatClock(shift.shift.start_time), formatEndClock(shift.shift.end_time)),
    `${shift.taxEnabled ? t("shifts.netPay") : t("shifts.grossPay")} ${formatMoney(shiftNetPay(shift), flags.currency)}`,
  ];
  if (shift.shift.recurring_id) parts.push(t("shifts.recurringShift"));
  if (flags.excluded) parts.push(t("shifts.excludedFromTotal"));
  if (flags.conflict) parts.push(t("shifts.accessibility.conflict"));
  if (flags.showJob && flags.job) parts.push(t("shifts.accessibility.workplace", flags.job.name));
  if (flags.note) parts.push(flags.note);
  return parts.join(", ");
}

/** ShiftRowCard: one shift or recurring occurrence. `actions` sits beside the card's tap target. */
export function ShiftRow({ shift, flags, onOpen, actions, className }: { shift: PricedShift; flags: ShiftRowFlags; onOpen: () => void; actions?: ReactNode; className?: string }) {
  const { shift: row, taxEnabled } = shift;
  const net = shiftNetPay(shift);
  const showBreakdown = taxEnabled && shiftTaxAmount(shift) > 0;
  const bottom = flags.excluded || (flags.showJob && flags.job) || showBreakdown;
  return (
    <div
      data-testid="shift-row"
      data-shift-id={row.id}
      data-conflict={flags.conflict || undefined}
      data-today={flags.today || undefined}
      className={cn(card, "@container group border-2 border-transparent", flags.conflict ? conflictTone : plainTone, flags.today && "border-brand", className)}
    >
      <button type="button" className={shiftButton} aria-label={rowLabel(shift, flags)} onClick={onOpen}>
        <DateLine date={row.shift_date} today={flags.today} />
        <span className={cn("justify-self-end text-title3 font-semibold whitespace-nowrap tabular-nums text-text", !bottom && "row-span-2 self-center", flags.excluded && "text-text-3 line-through")} data-testid="shift-pay">
          {formatMoney(net, flags.currency)}
        </span>
        <span className="flex items-center gap-1.5 text-subheadline text-text" dir="auto">
          {flags.conflict ? <AlertTriangle className="size-3.5 shrink-0 text-warning" aria-hidden /> : <Clock className="size-3.5 shrink-0 text-text-3" aria-hidden />}
          <span className="whitespace-nowrap tabular-nums" dir="ltr">{formatTimeRange(row.start_time, row.end_time)}</span>
          {row.recurring_id && <Repeat className="size-3.5 shrink-0 text-text-3" aria-hidden />}
        </span>
        {flags.excluded ? (
          <span className="justify-self-end text-end text-caption2 text-warning">{t("shifts.excludedFromTotal")}</span>
        ) : flags.showJob && flags.job ? (
          <JobBadge color={parseJobColor(flags.job.color) ?? JOB_BADGE_FALLBACK} size="small" className="max-w-24 justify-self-end truncate">
            {flags.job.name}
          </JobBadge>
        ) : showBreakdown ? (
          <span className="justify-self-end text-end text-footnote tabular-nums text-text-3">{formatAmount(shiftGrossPay(shift))} − {formatAmount(shiftTaxAmount(shift))}</span>
        ) : null}
        {flags.note && <span className="col-span-2 truncate text-footnote text-text-2">{flags.note}</span>}
      </button>
      {actions}
    </div>
  );
}

/** EventRowCard: one event on a date it covers. */
export function EventRow({ event, date, today, onOpen, actions, className }: { event: EventRow; date: string; today: boolean; onOpen: () => void; actions?: ReactNode; className?: string }) {
  const continuing = date !== event.start_date;
  const subtitle = event.is_all_day ? t("addShift.event.allDay") : formatTimeRange(event.start_time ?? "00:00", event.end_time ?? "00:00");
  const range = new Intl.DateTimeFormat(currentLocale(), { day: "numeric", month: "short", timeZone: "UTC" });
  const span = event.start_date === event.end_date ? null : `${range.format(new Date(`${event.start_date}T00:00:00Z`))} – ${range.format(new Date(`${event.end_date}T00:00:00Z`))}`;
  const label = [formatDate(date, { weekday: "long", day: "numeric", month: "long" }), ...(today ? [t("common.today")] : []), event.note, subtitle, ...(continuing && span ? [span] : [])].join(", ");
  return (
    <div data-testid="event-row" data-event-id={event.id} data-today={today || undefined} className={cn(card, "@container group border-2 border-transparent", plainTone, today && "border-brand", className)}>
      <button type="button" className={mainButton} aria-label={label} onClick={onOpen}>
        <span className="flex min-w-0 flex-col gap-1">
          <DateLine date={date} today={today} />
          <span className="flex items-center gap-1.5 text-subheadline text-text">
            <Clock className="size-3.5 shrink-0 text-text-3" aria-hidden />
            <span className="whitespace-nowrap tabular-nums">{subtitle}</span>
          </span>
        </span>
        <span className="flex min-w-0 max-w-[55%] flex-col items-end gap-1 text-end">
          <span className="line-clamp-2 text-title3 font-semibold wrap-anywhere text-text">{event.note}</span>
          {continuing && span && <span className="text-caption2 text-text-3">{span}</span>}
        </span>
      </button>
      {actions}
    </div>
  );
}
