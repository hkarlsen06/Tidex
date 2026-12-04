import { type PricedShift, payoutTotalsByCurrency } from "@payroll";
import { TriangleAlert } from "lucide-react";
import { Component, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type JobRow, useEvents } from "@/data/reads";
import { useUserSettings } from "@/data/settings";
import { useViewer } from "@/data/viewer";
import { saveCarriedShiftAsDraft } from "@/features/add/draftStorage";
import { carriedShift } from "@/features/onboarding/storage";
import { useFunnel } from "@/features/onboarding/useFunnel";
import { JobPaySetupSheet } from "@/features/pay";
import { celebratePaydayIfNeeded, useCelebrationIdle, useNewlyAddedDates } from "@/features/celebration";
import { MonthPager } from "@/features/month/MonthPager";
import { EventDetailsSheet } from "@/features/schedule/details/EventDetailsSheet";
import { ShiftDetailsSheet } from "@/features/schedule/details/ShiftDetailsSheet";
import { sharedMonth, useSharedMonth } from "@/features/month/store";
import { t, textDirection } from "@/i18n";
import { Logo, toast, useIsWide } from "@/ui";
import { FEATURED_SLOT } from "./CardParts";
import { ClockButtons, ClockOutReviewSheet, clockErrorText, JobChooserSheet } from "./clock/ClockSheets";
import type { ClockSession } from "./clock/session";
import { sessionSoFar, shiftSoFar } from "./clock/soFar";
import { clockJobs, useClock } from "./clock/useClock";
import { browserTimeZone, type PayrollRows, todayIn, useNow, usePayrollRows } from "./data";
import { FeaturedShiftActionsSheet } from "./FeaturedShiftActionsSheet";
import { EmptyShiftCard, FeaturedEventCard, FeaturedShiftCard, FirstShiftPrompt, type ShiftFooter } from "./FeaturedCards";
import { relativeText } from "./format";
import { eventCountdown, payoutAmount, payoutContext, receivedKey, shiftCountdown } from "./model";
import { PayoutCard, PayoutCardSkeleton } from "./PayoutCard";
import { PayoutDetailsSheet } from "./PayoutDetailsSheet";
import { TotalCard } from "./TotalCard";
import { type HomeData, hasBaselineWage, needsWorkSetup, useHomeData } from "./useHomeData";
import { WorkSetupPlaceholder } from "./WorkSetupPlaceholder";

/** Home (DashboardView): the month's pay, clock in and out, the next payout and the next shift. */
export function HomeScreen() {
  const [attempt, setAttempt] = useState(0);
  const wide = useIsWide();
  return (
    <div className="flex min-h-[calc(100dvh-4.5rem-env(safe-area-inset-bottom))] flex-col md:min-h-dvh">
      {wide ? (
        <header className="flex items-center justify-between gap-4 px-8 pt-5">
          <h1 className="text-large-title font-bold tracking-tight text-text">{t("tabs.home")}</h1>
          <MonthPager className="w-80" />
        </header>
      ) : (
        <header className="flex h-14 items-center px-6">
          <h1 className="flex items-center" aria-label={t("tabs.home")}>
            <Logo size={32} />
          </h1>
        </header>
      )}
      <HomeErrorBoundary key={attempt} onRetry={() => setAttempt((n) => n + 1)}>
        <HomeContent />
      </HomeErrorBoundary>
      {!wide && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom)+0.5rem)] z-30 flex justify-center px-4">
          <MonthPager className="pointer-events-auto" />
        </div>
      )}
    </div>
  );
}

function HomeContent() {
  const rows = usePayrollRows();
  const timeZone = useMemo(browserTimeZone, []);
  if (rows && needsWorkSetup(rows.jobs, rows.snapshots)) return <WorkSetupPlaceholder friends />;
  return <Dashboard rows={rows} timeZone={timeZone} />;
}

/** The centred card column; the bottom padding keeps it clear of the floating month pager. */
function Column({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div className="flex flex-1 flex-col justify-center px-6 pt-4 pb-[4.5rem] sm:px-10 md:pb-10">
      <div className="mx-auto flex w-full max-w-[500px] flex-col gap-6" aria-label={label} role={label ? "group" : undefined}>
        {children}
      </div>
    </div>
  );
}

function Dashboard({ rows, timeZone }: { rows: PayrollRows | undefined; timeZone: string }) {
  const { year, month } = useSharedMonth();
  const displayYM = useMemo(() => ({ year, month }), [year, month]);
  const settings = useUserSettings();
  const showClock = settings?.show_dashboard_clock_buttons ?? true;
  // Totals and the payout only move when a shift ends or a day turns; the featured slot ticks itself.
  const coarseNow = useNow(30_000);
  const data = useHomeData(rows, displayYM, coarseNow, timeZone);

  if (!rows || !data) {
    return (
      <Column label={t("common.loading")}>
        <div aria-hidden className="contents">
          <TotalCard total={null} year={year} month={month} />
          {showClock && <ClockButtons canClockIn={false} canClockOut={false} onClockIn={() => {}} onClockOut={() => {}} skeleton />}
          <div className="flex flex-col gap-3">
            <PayoutCardSkeleton />
            <EmptyShiftCard loading />
          </div>
        </div>
      </Column>
    );
  }
  return <LoadedDashboard rows={rows} data={data} timeZone={timeZone} showClock={showClock} />;
}

type PendingClockAction =
  | { kind: "clockIn"; jobId: string }
  | { kind: "commit"; jobId: string; start: number; end: number; chosenJobId: string | null };

function LoadedDashboard({ rows, data, timeZone, showClock }: { rows: PayrollRows; data: HomeData; timeZone: string; showClock: boolean }) {
  const viewer = useViewer();
  const now = useNow(1000);
  const clock = useClock({ shifts: rows.shifts, recurring: rows.recurring, displayedMonthShifts: data.monthShifts, timeZone, now });
  const jobs = useMemo(() => clockJobs(rows.jobs), [rows.jobs]);
  const [chooserOpen, setChooserOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [shiftId, setShiftId] = useState<string | null>(null);
  const [eventId, setEventId] = useState<string | null>(null);
  const [actionsShiftId, setActionsShiftId] = useState<string | null>(null);
  const events = useEvents();
  // Looked up on each render, so an edit that moves the shift out of the month closes its sheet.
  const detailShift = shiftId ? (data.monthShifts.find((s) => s.shift.id === shiftId) ?? null) : null;
  const detailEvent = eventId ? (events?.find((e) => e.id === eventId) ?? null) : null;
  const actionsShift = actionsShiftId ? (data.monthShifts.find((s) => s.shift.id === actionsShiftId) ?? null) : null;
  const [announcement, setAnnouncement] = useState("");
  const swipe = useMonthSwipe();

  // Payout received override, per displayed month.
  const key = receivedKey(viewer.id, data.displayYM);
  const [markedReceived, setMarkedReceived] = useState(() => localStorage.getItem(key) === "true");
  useEffect(() => setMarkedReceived(localStorage.getItem(key) === "true"), [key]);
  const setReceived = (received: boolean) => {
    if (received) localStorage.setItem(key, "true");
    else localStorage.removeItem(key);
    setMarkedReceived(received);
  };
  const minute = Math.floor(now / 60_000);
  const context = useMemo(
    () => payoutContext({ payout: data.payout, displayYM: data.displayYM, jobs: rows.jobs, settings: rows.settings, markedReceived, now, timeZone }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.payout, data.displayYM, rows.jobs, rows.settings, markedReceived, minute, timeZone],
  );

  // A payday shows its celebration once (ShiftCompletionCelebrationManager.celebratePaydayIfNeeded).
  const payday = payoutTotalsByCurrency(data.payout)[0];
  const paydayAmount = payoutAmount(payday);
  const today = todayIn(timeZone, now).today;
  // It waits for any other celebration to close first, like iOS's paydayCelebrationID.
  const celebrationIdle = useCelebrationIdle();
  useEffect(() => {
    if (!celebrationIdle || !context.showsReceivedToggle || paydayAmount <= 0) return;
    celebratePaydayIfNeeded({ userId: viewer.id, payoutDate: data.payout.payoutDate, today, amount: paydayAmount, currency: payday.currency });
  }, [celebrationIdle, context.showsReceivedToggle, paydayAmount, data.payout.payoutDate, payday.currency, today, viewer.id]);

  // A session cleared elsewhere (another tab, the 24-hour limit, a hand-over) closes its review.
  useEffect(() => {
    if (!clock.session) setReviewOpen(false);
  }, [clock.session]);

  useClockTitle(clock.active.kind === "temporary" ? clock.active.session.startedAt : null, now);

  const announce = (message: string) => {
    setAnnouncement("");
    window.setTimeout(() => setAnnouncement(message), 50);
  };

  // A job without a wage gets its pay set up first, then the clock action goes on, as on iOS.
  const [paySetup, setPaySetup] = useState<PendingClockAction | null>(null);
  const [resume, setResume] = useState<PendingClockAction | null>(null);

  /** Clock in on a job, setting up a job without a wage first. */
  const clockInOn = (jobId: string) => {
    if (!hasBaselineWage(jobId, rows.snapshots)) {
      setPaySetup({ kind: "clockIn", jobId });
      return;
    }
    if (clock.clockIn(jobId)) announce(t("dashboard.accessibility.clockedIn"));
  };

  const onClockIn = () => {
    if (!clock.canClockIn) return;
    if (jobs.length === 1) clockInOn(jobs[0].id);
    else setChooserOpen(true);
  };

  const onClockOut = () => {
    if (!clock.canClockOut) return;
    if (clock.active.kind === "temporary") setReviewOpen(true);
    else void endNow();
  };

  /** Ends the shift with `shiftId` now, or without one the shift Clock out ends. */
  const endNow = async (shiftId?: string) => {
    const outcome = await clock.endShiftNow(shiftId);
    if (outcome.status === "ok") announce(t("dashboard.accessibility.clockedOut"));
    else if (outcome.status === "error") toast.error(clockErrorText(outcome.error));
    else if (outcome.status === "conflict") toast.error(t("common.error.conflict"));
    else toast.error(outcome.message);
  };

  const onSaveReview = async (start: number, end: number, jobId: string | null) => {
    const target = jobId ?? clock.session?.jobId ?? jobs[0]?.id ?? null;
    if (target && !hasBaselineWage(target, rows.snapshots)) {
      setReviewOpen(false);
      setPaySetup({ kind: "commit", jobId: target, start, end, chosenJobId: jobId });
      return;
    }
    return commitReview(start, end, jobId);
  };

  const commitReview = async (start: number, end: number, jobId: string | null) => {
    const outcome = await clock.commit(start, end, jobId);
    if (outcome.status === "ok") {
      announce(t("dashboard.accessibility.clockedOut"));
      return;
    }
    if (outcome.status === "error") return { error: clockErrorText(outcome.error) };
    return { error: t("common.error.generic") };
  };

  // Runs the held action once the live rows show the new wage, so it doesn't loop back into setup.
  useEffect(() => {
    if (!resume || !hasBaselineWage(resume.jobId, rows.snapshots)) return;
    setResume(null);
    if (resume.kind === "clockIn") {
      if (clock.clockIn(resume.jobId)) announce(t("dashboard.accessibility.clockedIn"));
      return;
    }
    void commitReview(resume.start, resume.end, resume.chosenJobId).then((failure) => failure && toast.error(failure.error));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resume, rows.snapshots]);

  return (
    <>
      <Column>
        <div {...swipe} className="contents">
          <TotalCard total={data.total} year={data.displayYM.year} month={data.displayYM.month} />
        </div>
        {showClock && (
          <ClockButtons canClockIn={clock.canClockIn} canClockOut={clock.canClockOut} onClockIn={onClockIn} onClockOut={onClockOut} />
        )}
        <div className="flex flex-col gap-3" {...swipe}>
          <PayoutCard
            payout={data.payout}
            context={context}
            markedReceived={markedReceived}
            onSetReceived={setReceived}
            onOpen={() => setDetailsOpen(true)}
            now={now}
            timeZone={timeZone}
          />
          <FeaturedSlot rows={rows} data={data} clockSession={clock.active.kind === "temporary" ? clock.active.session : null} now={now} timeZone={timeZone} 
            onOpenReview={() => setReviewOpen(true)}
            onOpenShift={setShiftId}
            onOpenShiftActions={setActionsShiftId}
            onOpenEvent={setEventId}
            showClock={showClock}
          />
        </div>
      </Column>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      <JobChooserSheet
        open={chooserOpen}
        onOpenChange={setChooserOpen}
        jobs={jobs}
        onSelect={(jobId) => {
          setChooserOpen(false);
          clockInOn(jobId);
        }}
      />
      {reviewOpen && clock.session && (
        <ClockOutReviewSheet
          session={clock.session}
          jobs={jobs}
          timeZone={timeZone}
          onOpenChange={setReviewOpen}
          onSave={onSaveReview}
          onDiscard={() => {
            clock.discard();
            announce(t("dashboard.accessibility.clockedOut"));
          }}
        />
      )}
      <ShiftDetailsSheet shift={detailShift} open={detailShift !== null} onOpenChange={(open) => !open && setShiftId(null)} />
      <EventDetailsSheet event={detailEvent} open={detailEvent !== null} onOpenChange={(open) => !open && setEventId(null)} />
      <FeaturedShiftActionsSheet
        open={actionsShift !== null}
        onOpenChange={(open) => !open && setActionsShiftId(null)}
        onDetails={() => {
          setShiftId(actionsShiftId);
          setActionsShiftId(null);
        }}
        onEndNow={() => {
          setActionsShiftId(null);
          if (actionsShiftId && !clock.busy) void endNow(actionsShiftId);
        }}
      />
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
      <PayoutDetailsSheet
        open={detailsOpen}
        onOpenChange={setDetailsOpen}
        payout={data.payout}
        label={context.label}
        previousPayout={data.previousPayout}
        payoutShifts={data.payoutShifts}
        jobs={rows.jobs}
        adjustments={rows.adjustments}
      />
    </>
  );
}

const jobCurrency = (jobs: readonly JobRow[], jobId: string | null | undefined, fallback: string) =>
  jobs.find((j) => j.id === jobId)?.currency ?? fallback;

/** The second card (featured section): the clock session, the next shift or event, or a way to add one. */
function FeaturedSlot({
  rows,
  data,
  clockSession,
  now,
  timeZone,
  onOpenReview,
  onOpenShift,
  onOpenShiftActions,
  onOpenEvent,
  showClock,
}: {
  rows: PayrollRows;
  data: HomeData;
  clockSession: ClockSession | null;
  now: number;
  timeZone: string;
  onOpenReview: () => void;
  onOpenShift: (id: string) => void;
  onOpenShiftActions: (id: string) => void;
  onOpenEvent: (id: string) => void;
  showClock: boolean;
}) {
  const highlighted = useNewlyAddedDates();
  const viewer = useViewer();
  const funnel = useFunnel();
  const carried = useMemo(() => carriedShift.read(), []);
  const fallbackCurrency = data.total.currency;
  let content: ReactNode;

  if (clockSession) {
    const shift = sessionSoFar(clockSession, rows, now, timeZone);
    content = (
      <FeaturedShiftCard
        shift={shift}
        currency={jobCurrency(rows.jobs, shift.jobId, fallbackCurrency)}
        footer={{ kind: "countdown", text: t("common.inProgress"), status: "active" }}
        progress={0}
        endSkeleton
        onClick={onOpenReview}
        label={`${t("dashboard.clockOutReviewTitle")}, ${t("common.inProgress")}`}
      />
    );
  } else if (data.featured?.kind === "shift") {
    const featured = data.featured;
    const countdown = featured.isBestShift || !data.isViewingCurrentMonth ? null : shiftCountdown(featured.shift.shift, now, timeZone);
    const active = countdown?.status === "active";
    const shift: PricedShift = active ? shiftSoFar(featured.shift, rows, now, timeZone) : featured.shift;
    const footer: ShiftFooter | null = featured.isBestShift
      ? { kind: "best" }
      : countdown === null
        ? null
        : countdown.status === "active"
          ? { kind: "countdown", text: t("common.inProgress"), status: "active", finalSeconds: countdown.finalSeconds }
          : { kind: "countdown", text: relativeText(countdown.relative), status: countdown.status };
    content = (
      <FeaturedShiftCard
        shift={shift}
        currency={jobCurrency(rows.jobs, featured.shift.jobId, fallbackCurrency)}
        footer={footer}
        progress={active ? countdown.progress : null}
        highlight={highlighted.has(shift.shift.shift_date)}
        // A running shift with the clock buttons hidden asks what to do first, like iOS's action dialog.
        onClick={() => (active && !showClock ? onOpenShiftActions(featured.shift.shift.id) : onOpenShift(featured.shift.shift.id))}
      />
    );
  } else if (data.featured?.kind === "event") {
    const { event, coveredDate } = data.featured;
    const timed = eventCountdown(event, now, timeZone);
    const footer: ShiftFooter | null = !timed
      ? null
      : {
          kind: "countdown",
          status: timed.status,
          text: timed.countdown.status === "active" ? t("common.inProgress") : relativeText(timed.countdown.relative),
          finalSeconds: timed.countdown.status === "active" ? timed.countdown.finalSeconds : null,
        };
    content = <FeaturedEventCard event={event} coveredDate={coveredDate} footer={footer} onClick={() => onOpenEvent(event.id)} />;
  } else if (!data.hasAnyShifts) {
    content = (
      <FirstShiftPrompt
        carried={carried}
        onAdd={() => {
          if (!carried) return;
          if (saveCarriedShiftAsDraft(viewer.id, carried, todayIn(timeZone, now).today)) void funnel.record("demo_shift_prefilled", viewer.id);
          carriedShift.clear();
        }}
      />
    );
  } else {
    content = <EmptyShiftCard />;
  }
  return <div className={FEATURED_SLOT}>{content}</div>;
}

/** While clocked in, the tab title shows the time on the clock so another tab can see it. */
function useClockTitle(startedAt: number | null, now: number) {
  const original = useRef<string | null>(null);
  useEffect(() => {
    if (startedAt === null) return;
    original.current ??= document.title;
    return () => {
      if (original.current !== null) document.title = original.current;
      original.current = null;
    };
  }, [startedAt]);
  useEffect(() => {
    if (startedAt === null) return;
    const total = Math.max(0, Math.floor((now - startedAt) / 1000));
    const h = Math.floor(total / 3600);
    const m = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
    const s = String(total % 60).padStart(2, "0");
    document.title = `${h}:${m}:${s} · ${t("dashboard.accessibility.clockedIn")} · Tidex`;
  }, [startedAt, now]);
}

/**
 * A horizontal swipe of 30 px or more over the cards steps the month (DragGesture minimumDistance
 * 30), reversed in right-to-left languages. The click that ends a swipe is swallowed.
 */
function useMonthSwipe() {
  const start = useRef<{ x: number; y: number } | null>(null);
  const swallowClick = useRef(false);
  const onPointerDown = useCallback((e: React.PointerEvent) => {
    start.current = { x: e.clientX, y: e.clientY };
    swallowClick.current = false;
  }, []);
  const onPointerUp = useCallback((e: React.PointerEvent) => {
    const from = start.current;
    start.current = null;
    if (!from) return;
    const dx = e.clientX - from.x;
    const dy = e.clientY - from.y;
    if (Math.abs(dx) < 30 || Math.abs(dx) <= Math.abs(dy)) return;
    swallowClick.current = true;
    const forward = textDirection() === "rtl" ? dx > 0 : dx < 0;
    if (forward) sharedMonth.goToNext();
    else sharedMonth.goToPrevious();
  }, []);
  const onClickCapture = useCallback((e: React.MouseEvent) => {
    if (!swallowClick.current) return;
    swallowClick.current = false;
    e.preventDefault();
    e.stopPropagation();
  }, []);
  return { onPointerDown, onPointerUp, onClickCapture, style: { touchAction: "pan-y" } as const };
}

/** The error view (DashboardView errorView): shown only when nothing has loaded. */
function HomeError({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="mx-auto flex w-full max-w-[500px] flex-1 flex-col items-center justify-center gap-4 px-10 pb-[4.5rem] text-center">
      <TriangleAlert className="size-12 text-warning" aria-hidden />
      <p className="text-body font-medium text-text">{t("dashboard.loadError")}</p>
      <p className="text-subheadline text-text-2">{t("common.error.loadFailed")}</p>
      <button type="button" onClick={onRetry} className="rounded-lg bg-brand/10 px-5 py-3 text-subheadline font-medium text-link">
        {t("common.retry")}
      </button>
    </div>
  );
}

class HomeErrorBoundary extends Component<{ children: ReactNode; onRetry: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error(error);
  }
  render() {
    return this.state.failed ? <HomeError onRetry={this.props.onRetry} /> : this.props.children;
  }
}

