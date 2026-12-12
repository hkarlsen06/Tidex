import { Check, ChevronsUpDown, Moon, Play, Square, Trash2 } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import type { JobRow } from "@/data/reads";
import { currentLocale, t } from "@/i18n";
import { TimeRangeInput } from "@/features/shifts/TimeRangeInput";
import { Button, cn, Sheet, SheetActions } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { fade, spring } from "@/ui/motion";
import { WorkplaceName } from "../CardParts";
import { longDate } from "../format";
import type { ClockOutReview } from "./endSession";
import { type ClockOutError, type ClockSession, durationParts, isoDate, minuteAligned, resolveReviewRange, timeString } from "./session";

/** Clock in and Clock out, side by side (clockButtonsSection). */
export function ClockButtons({
  canClockIn,
  canClockOut,
  onClockIn,
  onClockOut,
  skeleton = false,
}: {
  canClockIn: boolean;
  canClockOut: boolean;
  onClockIn: () => void;
  onClockOut: () => void;
  skeleton?: boolean;
}) {
  const button = (label: string, Icon: typeof Play, enabled: boolean, onClick: () => void) => (
    <button
      type="button"
      disabled={!enabled}
      onClick={onClick}
      // DashboardClockButtonStyle: a press sinks it to 0.98, and a release springs it back, as Button does.
      className={cn(
        "press-control flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-full px-2 py-1.5 text-subheadline font-medium text-balance wrap-anywhere @max-[19rem]:text-footnote",
        enabled ? "bg-brand/8 text-link ring-1 ring-brand/25 ring-inset hover:bg-brand/12 active:bg-brand/16" : "bg-surface text-text-3",
      )}
    >
      <Icon className="size-3 shrink-0 fill-current" aria-hidden />
      {label}
    </button>
  );
  return (
    <div className="@container grid grid-cols-[repeat(auto-fit,minmax(min(7.5rem,100%),1fr))] gap-2.5" aria-hidden={skeleton || undefined}>
      {button(t("dashboard.clockIn"), Play, canClockIn && !skeleton, onClockIn)}
      {button(t("dashboard.clockOut"), Square, canClockOut && !skeleton, onClockOut)}
    </div>
  );
}

/** Pick the job to clock in to, or to save a reviewed shift on (JobChooserSheet). */
export function JobChooserSheet({
  open,
  onOpenChange,
  jobs,
  selectedJobId,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  jobs: readonly JobRow[];
  selectedJobId?: string | null;
  onSelect: (jobId: string) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t("settings.pay.choose_job.title")} size="sm">
      {jobs.length === 0 ? (
        <p className="py-6 text-center text-subheadline text-text-2">{t("settings.pay.chooseJob.empty")}</p>
      ) : (
        <ul className="grouped-separators overflow-hidden rounded-lg bg-surface">
          {jobs.map((job) => {
            const selected = job.id === selectedJobId;
            return (
              <li key={job.id}>
                <button
                  type="button"
                  aria-pressed={selectedJobId === undefined ? undefined : selected}
                  onClick={() => onSelect(job.id)}
                  className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-start transition-colors hover:bg-surface-2/60 active:bg-surface-2"
                >
                  <span className="min-w-0 flex-1">
                    <WorkplaceName name={job.name} color={job.color} className="max-w-full rounded-md px-3 py-2 whitespace-normal" />
                  </span>
                  {job.is_default && (
                    <span className="shrink-0 rounded-full bg-brand/14 px-2.5 py-1 text-caption font-semibold text-link">
                      {t("settings.pay.choose_job.default_badge")}
                    </span>
                  )}
                  {selected && <Check className="size-5 shrink-0 text-link" aria-hidden />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Sheet>
  );
}

const ERRORS: Record<ClockOutError, Parameters<typeof t>[0]> = {
  alreadySaved: "web.clock.error.alreadySaved",
  clockChanged: "web.clock.error.clockChanged",
  clockChangedEndNow: "web.clock.error.clockChangedEndNow",
  invalidRange: "dashboard.clock.error.invalidRange",
  maxDurationExceeded: "dashboard.clock.error.maxDurationExceeded",
  noActiveSession: "dashboard.clock.error.noActiveSession",
  sessionEnded: "web.clock.error.sessionEnded",
};

/** "7 hr, 30 min" in the app's language, like Duration.formatted(.units(width: .abbreviated)). */
function durationText(hours: number, minutes: number) {
  const DurationFormat = (Intl as unknown as { DurationFormat?: new (l: string, o: object) => { format(d: object): string } }).DurationFormat;
  if (DurationFormat) return new DurationFormat(currentLocale(), { style: "short" }).format({ hours, minutes });
  const unit = (value: number, u: string) => new Intl.NumberFormat(currentLocale(), { style: "unit", unit: u, unitDisplay: "short" }).format(value);
  return [hours ? unit(hours, "hour") : null, minutes || !hours ? unit(minutes, "minute") : null].filter(Boolean).join(", ");
}

/**
 * Review a clocked shift before saving it (ClockOutReviewSheet): start and end (an end before
 * the start is the next day), the job when there are several, Save, or Discard.
 */
export function ClockOutReviewSheet({
  open,
  session,
  jobs,
  timeZone,
  onOpenChange,
  onSave,
  onDiscard,
}: {
  open: boolean;
  session: ClockSession;
  jobs: readonly JobRow[];
  timeZone: string;
  onOpenChange: (open: boolean) => void;
  onSave: (review: ClockOutReview) => Promise<{ error?: string } | void>;
  onDiscard: () => void;
}) {
  const reduce = useReducedMotion();
  // Snapshotted once: the end does not tick while the sheet is open, and Save is for this session.
  const [initial] = useState(() => {
    const original = { start: session.startedAt, end: minuteAligned(Math.max(Date.now(), session.startedAt + 60_000)) };
    return {
      sessionId: session.id,
      original,
      start: timeString(original.start, timeZone),
      end: timeString(original.end, timeZone),
    };
  });
  const [start, setStart] = useState<string | null>(initial.start);
  const [end, setEnd] = useState<string | null>(initial.end);
  const [jobId, setJobId] = useState<string | null>(session.jobId ?? jobs[0]?.id ?? null);
  const [chooserOpen, setChooserOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Home mounts a fresh review for each opening. A sheet that mounts open appears in place, so this
  // one opens a render later and slides in.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const range = useMemo(
    () => (start && end ? resolveReviewRange(start, end, initial.original, timeZone) : null),
    [start, end, initial, timeZone],
  );
  const duration = range ? durationParts(range.start, range.end) : null;
  const selectedJob = jobs.find((j) => j.id === jobId) ?? jobs[0];
  const valid = range !== null && range.end > range.start;

  async function save() {
    if (!range || saving) return;
    setSaving(true);
    setError(null);
    const result = await onSave({ sessionId: initial.sessionId, start: range.start, end: range.end, jobId: selectedJob?.id ?? jobId });
    setSaving(false);
    if (result && result.error) setError(result.error);
    else onOpenChange(false);
  }

  return (
    <Sheet
      open={open && mounted}
      onOpenChange={(next) => !saving && onOpenChange(next)}
      title={t("dashboard.clockOutReviewTitle")}
      dismissible={!saving}
      footer={
        <>
          <SheetActions onCancel={() => onOpenChange(false)} cancelDisabled={saving}>
            <Button disabled={!valid} loading={saving} onClick={() => void save()}>
              {t("common.save")}
            </Button>
          </SheetActions>
          <button
            type="button"
            className="mx-auto inline-flex min-h-11 items-center gap-2 rounded-full px-3 py-2 text-callout font-semibold text-danger disabled:text-text-3"
            disabled={saving}
            onClick={() => {
              onDiscard();
              onOpenChange(false);
            }}
          >
            <Trash2 className="size-4" aria-hidden />
            {t("dashboard.clockOutDiscardShift")}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col items-center gap-1 text-center" role="group">
          <motion.p
            key={duration ? `${duration.hours}:${duration.minutes}` : "none"}
            initial={reduce ? false : { opacity: 0.4, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ opacity: fade.in, y: spring.page }}
            className={cn("text-[2rem] leading-tight font-semibold tabular-nums", duration ? "text-text" : "text-text-3")}
            aria-live="polite"
          >
            {duration ? durationText(duration.hours, duration.minutes) : "--"}
          </motion.p>
          {/* Keeps its line while a time is half typed, so the form below doesn't jump up. */}
          <p className="min-h-[1lh] text-subheadline text-text-2">{range && longDate(isoDate(range.start, timeZone))}</p>
        </div>
        <div className="flex flex-col gap-4 rounded-2xl bg-surface p-4">
          <TimeRangeInput
            start={start}
            end={end}
            onChange={(times) => {
              setStart(times.start);
              setEnd(times.end);
            }}
          />
          {jobs.length > 1 && selectedJob && (
            <>
              <div className="h-px bg-separator" />
              <button type="button" onClick={() => setChooserOpen(true)} className="flex min-h-11 items-center gap-2 text-start">
                <span className="flex-1 text-subheadline text-text-2">{t("settings.pay.choose_job.title")}</span>
                <WorkplaceName name={selectedJob.name} color={selectedJob.color} className="max-w-[60%] text-caption" />
                <ChevronsUpDown className="size-3.5 text-text-3" aria-hidden />
              </button>
            </>
          )}
        </div>
        <Collapse open={!!range?.crossesMidnight} gap={16}>
          <p className="flex items-center gap-2 text-footnote text-text-2">
            <Moon className="size-3.5 shrink-0" aria-hidden />
            {t("shifts.crossMidnightInfo")}
          </p>
        </Collapse>
        <Collapse open={!!error} gap={16}>
          {error && (
            <p role="alert" className="text-footnote text-danger">
              {error}
            </p>
          )}
        </Collapse>
      </div>
      <JobChooserSheet
        open={chooserOpen}
        onOpenChange={setChooserOpen}
        jobs={jobs}
        selectedJobId={selectedJob?.id ?? null}
        onSelect={(id) => {
          setJobId(id);
          setChooserOpen(false);
        }}
      />
    </Sheet>
  );
}

export const clockErrorText = (error: ClockOutError) => t(ERRORS[error]);

