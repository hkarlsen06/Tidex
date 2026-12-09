import { useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useNotificationPreferences, useRecurringShifts, useShifts } from "@/data/reads";
import { useViewer } from "@/data/viewer";
import { useNeedsWorkSetup } from "@/features/home/useHomeData";
import { WorkSetupPlaceholder } from "@/features/home/WorkSetupPlaceholder";
import { celebrateDates, celebrateFirstShift, isFirstShiftSave } from "@/features/celebration";
import { AddJobSheet, JobPaySetupSheet } from "@/features/pay";
import { PayrollAdjustmentFormSheet, type PayrollAdjustmentFormContext } from "@/features/payroll";
import { askForNotifications, wantsShiftReminders } from "@/features/push";
import { MonthPager } from "@/features/month/MonthPager";
import { monthBounds, sharedMonth, useSharedMonth } from "@/features/month/store";
import { useClock } from "@/features/shifts/pricing";
import { previewRecurring } from "@/features/shifts/projection";
import { useShiftWrites } from "@/features/shifts/useShiftWrites";
import { storedEndTime } from "@/features/shifts/time";
import { MAX_TIME_CHIPS } from "@/features/shifts/timeInput";
import type { AddLink } from "@/features/schedule/linkSearch";
import { t } from "@/i18n";
import { Banner, Button, confirm, DEFAULT_CURRENCY, Page, PageHeader, SegmentedControl, Sheet, SkeletonRows, toast, useIsWide } from "@/ui";
import { BottomDock } from "@/app/BottomDock";
import { AddBar } from "./AddBar";
import { clearDraft, DRAFT_SAVE_DELAY_MS, loadDraft, saveDraft } from "./draftStorage";
import { JobPickerSheet } from "./JobPickerSheet";
import { type AddMode, eventDays, effectiveJobId, emptyDraft, formReducer, hasContent, idsForRows, initialState, MODES, submitBlockers } from "./model";
import { EventsMode } from "./EventsMode";
import { MODE_WIDTH } from "./modes";
import { RecurringMode } from "./RecurringMode";
import { RecurringPreviewSheet } from "./RecurringPreviewSheet";
import { SingleMode } from "./SingleMode";
import { usePaymentSuggestion } from "./paymentSuggestion";
import { useAddData, useAddPricing } from "./useAddData";

const MODE_LABELS = {
  single: () => t("addShift.modeSingle"),
  events: () => t("addShift.mode.events"),
  recurring: () => t("addShift.modeRecurring"),
} as const satisfies Record<AddMode, () => string>;

type PendingSetup = { jobId: string; then: "pick" | "add" };

export function AddScreen({ link = {} }: { link?: AddLink }) {
  const viewer = useViewer();
  const navigate = useNavigate();
  const wide = useIsWide();
  const { today } = useClock();
  const { year, month } = useSharedMonth();
  const data = useAddData();
  const needsWorkSetup = useNeedsWorkSetup();
  // A failed save stays on screen with Retry (AddShiftScreenContent.submitErrorBanner), so the write's own toast stays off.
  const lastError = useRef<string | null>(null);
  const writes = useShiftWrites({ reportInsertError: (message) => (lastError.current = message) });
  const storedShifts = useShifts();
  const storedPatterns = useRecurringShifts();
  const prefs = useNotificationPreferences();

  const [state, dispatch] = useReducer(formReducer, undefined, () => initialState(loadDraft(viewer.id, today) ?? emptyDraft(today)));
  const { draft } = state;
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ message: string; partial: boolean } | null>(null);
  const [paying, setPaying] = useState<PayrollAdjustmentFormContext | null>(null);
  const [requirements, setRequirements] = useState(false);
  const [pickingJob, setPickingJob] = useState(false);
  const [previewing, setPreviewing] = useState(false);

  // An empty Schedule day or a push link hands its date over once, and wins over a restored draft.
  // A link's mode comes after its date, as on iOS, so Events takes the day as the event's.
  useEffect(() => {
    const date = link.date ?? sharedMonth.takePreselectedDate();
    if (date) {
      dispatch({ type: "preselect", date });
      sharedMonth.goTo(Number(date.slice(0, 4)), Number(date.slice(5, 7)));
    }
    if (link.mode) dispatch({ type: "mode", mode: link.mode });
    if (link.date || link.mode) void navigate({ to: ".", search: {}, replace: true });
  }, [link.date, link.mode, navigate]);

  // The form is kept for an hour: stored shortly after each change, and again when the screen closes.
  const latest = useRef({ draft, today });
  latest.current = { draft, today };
  const discard = useRef(false);
  useEffect(() => {
    const id = window.setTimeout(() => saveDraft(viewer.id, draft, today), DRAFT_SAVE_DELAY_MS);
    return () => window.clearTimeout(id);
  }, [draft, today, viewer.id]);
  useEffect(
    () => () => {
      if (!discard.current) saveDraft(viewer.id, latest.current.draft, latest.current.today);
    },
    [viewer.id],
  );

  const jobs = data?.jobs ?? [];
  const jobId = effectiveJobId(jobs, draft.jobId);
  const job = jobs.find((j) => j.id === jobId) ?? null;
  const jobConfigured = jobId !== null && (data?.configured.has(jobId) ?? false);
  const currency = job?.currency ?? DEFAULT_CURRENCY.value;
  const pricing = useAddPricing(draft, jobId, jobConfigured, year, month);
  const payment = usePaymentSuggestion(draft, job, data, pricing);
  const blockers = submitBlockers(draft, { activeJobCount: jobs.length, jobId });
  const content = hasContent(draft, today);

  const preview = useMemo(() => {
    if (!previewing || !data || !draft.start || !draft.end) return null;
    return previewRecurring({ selectedDays: draft.days, interval: draft.interval, endCondition: draft.endCondition }, draft.start, storedEndTime(draft.end, draft.start), data.shifts, data.patterns);
  }, [previewing, data, draft.days, draft.interval, draft.endCondition, draft.start, draft.end]);

  // A job without a wage gets its pay set up in a sheet, then Add goes on with what was asked (requestPaySetup).
  const [paySetup, setPaySetup] = useState<PendingSetup | null>(null);
  const [resume, setResume] = useState<PendingSetup | null>(null);
  const [addingJob, setAddingJob] = useState(false);
  const sendToSetup = (id: string, then: PendingSetup["then"]) => setPaySetup({ jobId: id, then });

  const finish = (firstDay: string, celebrate?: { dates: Iterable<string>; first: boolean }) => {
    discard.current = true;
    clearDraft(viewer.id);
    dispatch({ type: "clear", today });
    toast.success(t("shifts.accessibility.saved"));
    if (celebrate) {
      const dates = [...celebrate.dates];
      celebrateDates(dates);
      if (celebrate.first && dates.length > 0) celebrateFirstShift();
    }
    sharedMonth.goTo(Number(firstDay.slice(0, 4)), Number(firstDay.slice(5, 7)));
    void navigate({ to: "/schedule" });
  };

  /**
   * Ids for the rows about to be sent, stored with the draft before the first write. `keepId(i)`
   * stores the new id row i goes out under when its old one names a deleted row.
   */
  const keepRowIds = (rows: readonly object[]) => {
    const { ids, rowIds } = idsForRows(draft, rows);
    const store = () => {
      saveDraft(viewer.id, { ...draft, rowIds }, today);
      dispatch({ type: "rowIds", rowIds: { ...rowIds } });
    };
    store();
    const keepId = (i: number) => (id: string) => {
      rowIds[JSON.stringify(rows[i])] = id;
      store();
    };
    return { ids, rowIds, keepId };
  };

  const submitSingle = async () => {
    const start = draft.start!;
    const end = storedEndTime(draft.end!, start);
    const first = isFirstShiftSave(storedShifts, storedPatterns);
    const rows = draft.dates.map((date) => ({ job_id: jobId!, shift_date: date, start_time: start, end_time: end }));
    const { ids, rowIds, keepId } = keepRowIds(rows);
    const saved: string[] = [];
    for (const [i, row] of rows.entries()) {
      if (!(await writes.insertShift({ ...row, id: ids[i] }, keepId(i)))) break;
      saved.push(row.shift_date);
    }
    const remaining = rows.filter((row) => !saved.includes(row.shift_date));
    if (remaining.length === 0) return finish(draft.dates[0]!, { dates: saved, first });
    // Only the dates that did not save stay chosen, with their ids, so a retry finishes the job
    // and a saved date chosen again makes a new shift.
    dispatch({ type: "dates", dates: remaining.map((row) => row.shift_date) });
    dispatch({ type: "rowIds", rowIds: idsForRows({ ...draft, rowIds }, remaining).rowIds });
    fail(saved.length > 0);
  };

  const fail = (partial: boolean) =>
    setFailure({ message: lastError.current ?? t("common.error.generic"), partial });

  const submitEvent = async () => {
    const { event } = draft;
    const days = eventDays(event);
    const first = days[0]!;
    const last = days[days.length - 1]!;
    const row = {
      start_date: event.allDay ? first : event.date,
      end_date: event.allDay ? last : event.date,
      is_all_day: event.allDay,
      ...(event.allDay ? {} : { start_time: draft.start!, end_time: storedEndTime(draft.end!, draft.start!) }),
      note: event.note.trim(),
      ...(event.reminders.length > 0 ? { notification_minutes_array: event.reminders } : {}),
      ...(event.allDay && event.reminders.length > 0 && event.anchorTime ? { notification_anchor_time: event.anchorTime } : {}),
    };
    const { ids, keepId } = keepRowIds([row]);
    const ok = await writes.insertEvent({ ...row, id: ids[0] }, keepId(0));
    if (ok) finish(first);
    else fail(false);
  };

  const submitRecurring = async () => {
    if (!preview) return;
    const start = draft.start!;
    const first = isFirstShiftSave(storedShifts, storedPatterns);
    const row = {
      job_id: jobId!,
      start_time: start,
      end_time: storedEndTime(draft.end!, start),
      repeat_interval_weeks: draft.interval,
      selected_days: draft.days,
      ...(draft.endCondition ? { end_condition: draft.endCondition } : {}),
    };
    // The exclusions stay out of the key: once the pattern is saved, the preview counts its own days as clashes.
    const { ids, keepId } = keepRowIds([row]);
    const ok = await writes.insertRecurring({ ...row, id: ids[0], exclusions: preview.conflicts }, keepId(0));
    if (ok) {
      setPreviewing(false);
      const skipped = new Set(preview.conflicts);
      finish(Object.values(draft.days).sort()[0]!, { dates: preview.projected.filter((date) => !skipped.has(date)), first });
    } else {
      setPreviewing(false);
      fail(false);
    }
  };

  // Like iOS, a save that will have reminders asks for notification permission. A browser asks from the save click.
  const askForReminders = () => {
    if (draft.mode === "events" ? draft.event.reminders.length > 0 : wantsShiftReminders(prefs)) askForNotifications();
  };

  const add = async () => {
    if (busy) return;
    if (blockers.length > 0) return setRequirements(true);
    if (draft.mode !== "events" && !jobConfigured) return sendToSetup(jobId!, "add");
    if (draft.mode === "recurring") return setPreviewing(true);
    askForReminders();
    setBusy(true);
    setFailure(null);
    lastError.current = null;
    try {
      await (draft.mode === "single" ? submitSingle() : submitEvent());
    } finally {
      setBusy(false);
    }
  };

  const confirmRecurring = async () => {
    askForReminders();
    setBusy(true);
    setFailure(null);
    lastError.current = null;
    try {
      await submitRecurring();
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    const sure = await confirm({
      title: t("addShift.startFreshConfirmTitle"),
      message: t("addShift.startFreshConfirmMessage"),
      confirmLabel: t("addShift.startFreshConfirmAction"),
      destructive: true,
    });
    if (!sure) return;
    clearDraft(viewer.id);
    setFailure(null);
    dispatch({ type: "clear", today });
  };

  const proposePayment = () => {
    if (!job || !payment || payment.gross === null) return;
    const date = draft.dates[0]!;
    setPaying({
      jobId: job.id,
      currency: job.currency,
      taxEnabled: true,
      payoutDate: date,
      jobOptions: [{ id: job.id, name: job.name, color: job.color }],
      prefill: { jobId: job.id, amount: Math.round(payment.gross * 100) / 100, category: "correction", description: job.name, payoutDate: date },
      allowsPayoutDateEditing: true,
    });
  };

  const pick = (id: string) => {
    setPickingJob(false);
    if (!data?.configured.has(id)) return sendToSetup(id, "pick");
    dispatch({ type: "job", jobId: id });
  };

  // Runs the held step once the live rows show the job's wage, so it doesn't loop back into setup.
  useEffect(() => {
    if (!resume || !data?.configured.has(resume.jobId)) return;
    setResume(null);
    dispatch({ type: "job", jobId: resume.jobId });
    if (resume.then === "add") void add();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resume, data]);

  // Until the jobs load, a form that may give way to the placeholder would only flash.
  if (needsWorkSetup !== false) {
    return (
      <Page width="wide">
        <PageHeader title={t("tabs.add")} />
        {needsWorkSetup && <WorkSetupPlaceholder />}
      </Page>
    );
  }

  const modeProps = { draft, dispatch, year, month, today };
  const bar = (
    <AddBar
      jobs={draft.mode === "events" ? [] : jobs}
      job={job}
      onPickJob={() => setPickingJob(true)}
      onAdd={() => void add()}
      addDisabled={blockers.length > 0}
      busy={busy && !previewing}
      hasContent={content}
      onClear={() => void clear()}
      docked={!wide}
    />
  );
  return (
    <Page width="wide">
      <PageHeader title={t("tabs.add")} actions={wide ? <MonthPager className="w-72" /> : undefined} />
      <div className={`${MODE_WIDTH} mb-4`}>
        <SegmentedControl
          aria-label={t("tabs.add")}
          value={draft.mode}
          onValueChange={(mode) => dispatch({ type: "mode", mode })}
          options={MODES.map((mode) => ({ value: mode, label: MODE_LABELS[mode]() }))}
        />
      </div>
      {failure && (
        <Banner
          tone="error"
          onDismiss={() => setFailure(null)}
          action={
            <Button variant="secondary" onClick={() => void add()} disabled={busy}>
              {t("common.retry")}
            </Button>
          }
          className={`${MODE_WIDTH} mb-4`}
        >
          <span data-testid="submit-error" className="whitespace-pre-line">
            {failure.partial ? `${t("addShift.single.partialSave")}\n${failure.message}` : failure.message}
          </span>
        </Banner>
      )}
      {!data ? (
        <SkeletonRows rows={4} />
      ) : (
        <>
          {draft.mode === "single" && <SingleMode {...modeProps} data={data} pricing={pricing} currency={currency} payment={payment} onProposePayment={proposePayment} />}
          {draft.mode === "recurring" && <RecurringMode {...modeProps} data={data} pricing={pricing} currency={currency} />}
          {draft.mode === "events" && <EventsMode {...modeProps} chips={data.pairs.slice(0, MAX_TIME_CHIPS)} />}
          {wide ? (
            bar
          ) : (
            <>
              {/* Over the tab bar like every tab's month controls, with room kept at the page's end. */}
              <BottomDock>{bar}</BottomDock>
              <div className="pb-dock" aria-hidden data-testid="add-dock-room" />
            </>
          )}
          <JobPickerSheet
            open={pickingJob}
            onOpenChange={setPickingJob}
            jobs={jobs}
            configured={data.configured}
            selectedId={jobId}
            onSelect={(j) => pick(j.id)}
            onAddJob={() => {
              setPickingJob(false);
              setAddingJob(true);
            }}
          />
          <AddJobSheet open={addingJob} onOpenChange={setAddingJob} onDone={(id) => setResume({ jobId: id, then: "pick" })} />
          {paySetup && (
            <JobPaySetupSheet
              jobId={paySetup.jobId}
              open
              onOpenChange={(open) => !open && setPaySetup(null)}
              onDone={() => {
                setResume(paySetup);
                setPaySetup(null);
              }}
            />
          )}
          {preview && draft.start && draft.end && (
            <RecurringPreviewSheet
              open={previewing}
              onOpenChange={setPreviewing}
              preview={preview}
              start={draft.start}
              end={storedEndTime(draft.end, draft.start)}
              indefinite={draft.endCondition === null}
              saving={busy}
              onConfirm={() => void confirmRecurring()}
            />
          )}
        </>
      )}
      <Sheet
        open={requirements}
        onOpenChange={setRequirements}
        size="sm"
        title={t("addShift.submitRequirements.title")}
        footer={<Button onClick={() => setRequirements(false)}>{t("common.ok")}</Button>}
      >
        <ul className="list-disc ps-5 text-body text-text" data-testid="submit-requirements">
          {(blockers.length > 0 ? blockers : (["addShift.submitRequirements.generic"] as const)).map((key) => (
            <li key={key}>{t(key)}</li>
          ))}
        </ul>
      </Sheet>
      {paying && (
        <PayrollAdjustmentFormSheet
          open
          onOpenChange={(open) => !open && setPaying(null)}
          context={paying}
          onSaved={() => finish(paying.payoutDate)}
        />
      )}
      {writes.sheets}
    </Page>
  );
}
