import { type PricedShift, payoutTotalsByCurrency } from "@payroll";
import { TriangleAlert } from "lucide-react";
import { motion } from "motion/react";
import { Component, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { BottomDock } from "@/app/BottomDock";
import { type JobRow, useEvents } from "@/data/reads";
import { useUserSettings } from "@/data/settings";
import { useViewer } from "@/data/viewer";
import { saveCarriedShiftAsDraft } from "@/features/add/draftStorage";
import { carriedShift } from "@/features/onboarding/storage";
import { useFunnel } from "@/features/onboarding/useFunnel";
import { JobPaySetupSheet } from "@/features/pay";
import { celebratePaydayIfNeeded, useCelebrationIdle, useNewlyAddedDates } from "@/features/celebration";
import { AddShiftButton, MonthPager } from "@/features/month/MonthPager";
import { EventDetailsSheet } from "@/features/schedule/details/EventDetailsSheet";
import { ShiftDetailsSheet } from "@/features/schedule/details/ShiftDetailsSheet";
import { useMonthSwipe } from "@/features/month/useMonthSwipe";
import { useSharedMonth } from "@/features/month/store";
import { t } from "@/i18n";
import { cn, LogoMark, Page, PageHeader, toast, useIsWide } from "@/ui";
import { fade } from "@/ui/motion";
import { FadeKey, FEATURED_SLOT } from "./CardParts";
import { ClockButtons, ClockOutReviewSheet, clockErrorText, JobChooserSheet } from "./clock/ClockSheets";
import type { ClockOutReview } from "./clock/endSession";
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
    <div className="flex min-h-[calc(100dvh-var(--banner-h,0px)-var(--tab-bar-space))] flex-col">
      {wide ? (
        <Page className="pb-0">
          <PageHeader
            title={t("tabs.home")}
            actions={
              <div className="flex items-center gap-2">
                <MonthPager className="w-72" />
                <AddShiftButton />
              </div>
            }
          />
        </Page>
      ) : (
        <header className="flex h-14 items-center px-5 sm:px-6 [@media(max-height:700px)]:h-11">
          <h1 className="flex items-center" aria-label={t("tabs.home")}>
            <LogoMark />
          </h1>
        </header>
      )}
      <HomeErrorBoundary key={attempt} onRetry={() => setAttempt((n) => n + 1)}>
        <HomeContent />
      </HomeErrorBoundary>
      {!wide && (
        <BottomDock>
          <div className="flex items-center gap-2">
            <MonthPager className="min-w-0 flex-1" />
            <AddShiftButton />
          </div>
        </BottomDock>
      )}
    </div>
  );
}

function HomeContent() {
  const rows = usePayrollRows();
  const timeZone = useMemo(browserTimeZone, []);
  // What replaces the loading cards fades in over where they were, as on iOS.
  const [cold] = useState(() => !rows);
  if (rows && needsWorkSetup(rows.jobs, rows.snapshots)) {
    return (
      <motion.div initial={cold ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={fade.in}>
        <WorkSetupPlaceholder friends />
      </motion.div>
    );
  }
  return <Dashboard rows={rows} timeZone={timeZone} />;
}

/** The centred card column; the bottom padding keeps it clear of the floating month pager. */
function Column({ children, label, reveal = false, className }: { children: ReactNode; label?: string; reveal?: boolean; className?: string }) {
  return (
    <div className="flex flex-1 flex-col justify-center px-5 pt-3 pb-dock sm:px-10 md:pb-10 [@media(max-height:700px)]:pt-0">
      <motion.div
        className={cn("mx-auto flex w-full min-w-0 max-w-[500px] flex-col gap-[clamp(0.75rem,3dvh,1.5rem)] [@media(max-height:700px)]:gap-3", className)}
        aria-label={label}
        role={label ? "group" : undefined}
        initial={reveal ? { opacity: 0 } : false}
        animate={{ opacity: 1 }}
        transition={fade.in}
      >
        {children}
      </motion.div>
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
  const [cold] = useState(() => !rows || !data);

  if (!rows || !data) {
    return (
      // One pulse for the whole skeleton, like iOS's shimmer, so loading reads apart from an empty month.
      <Column label={t("common.loading")} className="animate-pulse motion-reduce:animate-none">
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
  return <LoadedDashboard rows={rows} data={data} timeZone={timeZone} showClock={showClock} reveal={cold} />;
}

type PendingClockAction =
  | { kind: "clockIn"; jobId: string }
  | { kind: "commit"; jobId: string; review: ClockOutReview };

function LoadedDashboard({
  rows,
  data,
  timeZone,
  showClock,
  reveal,
}: {
  rows: PayrollRows;
  data: HomeData;
  timeZone: string;
  showClock: boolean;
  /** Fade in, because the loading cards were on screen first. */
  reveal: boolean;
}) {
  const viewer = useViewer();
  const now = useNow(1000);
  const clock = useClock({ shifts: rows.shifts, recurring: rows.recurring, displayedMonthShifts: data.monthShifts, timeZone, now });
  const jobs = useMemo(() => clockJobs(rows.jobs), [rows.jobs]);
  const [chooserOpen, setChooserOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  // The review stays rendered after it closes, so it slides away with its last session; each
  // opening mounts a fresh one with new times.
  const [reviewOpenings, setReviewOpenings] = useState(0);
  const reviewSession = useRef<ClockSession | null>(null);
  if (reviewOpen && clock.session) reviewSession.current = clock.session;
  const openReview = () => {
    setReviewOpenings((n) => n + 1);
    setReviewOpen(true);
  };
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
  useEffect(() => {
    const read = () => setMarkedReceived(localStorage.getItem(key) === "true");
    read();
    // Marked or unmarked in another tab.
    window.addEventListener("storage", read);
    return () => window.removeEventListener("storage", read);
  }, [key]);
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
  // The setup stays rendered with its job after it closes, so it slides away.
  const paySetupJob = useRef<string | null>(null);
  if (paySetup) paySetupJob.current = paySetup.jobId;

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
    if (clock.active.kind === "temporary") openReview();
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

  const onSaveReview = async (review: ClockOutReview) => {
    const target = review.jobId ?? clock.session?.jobId ?? jobs[0]?.id ?? null;
    if (target && !hasBaselineWage(target, rows.snapshots)) {
      setReviewOpen(false);
      setPaySetup({ kind: "commit", jobId: target, review });
      return;
    }
    return commitReview(review);
  };

  const commitReview = async (review: ClockOutReview) => {
    const outcome = await clock.commit(review);
    if (outcome.status === "ok") {
      announce(t("dashboard.accessibility.clockedOut"));
      return;
    }
    // The session has ended, so the review has closed or is about to, and the error shows as a toast.
    if (outcome.status === "error" && (outcome.error === "alreadySaved" || outcome.error === "sessionEnded")) {
      toast.error(clockErrorText(outcome.error));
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
    void commitReview(resume.review).then((failure) => failure && toast.error(failure.error));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resume, rows.snapshots]);

  return (
    <>
      <Column reveal={reveal}>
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
            onOpenReview={openReview}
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
      {reviewSession.current && (
        <ClockOutReviewSheet
          key={reviewOpenings}
          open={reviewOpen && !!clock.session}
          session={reviewSession.current}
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
      {paySetupJob.current && (
        <JobPaySetupSheet
          jobId={paySetupJob.current}
          open={paySetup !== null}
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
  // A month that brings another kind of card fades it in; the same kind only updates, so its amount rolls.
  const kind = clockSession ? "clock" : (data.featured?.kind ?? (data.hasAnyShifts ? "empty" : "first"));
  return (
    <FadeKey id={kind} className={FEATURED_SLOT}>
      {content}
    </FadeKey>
  );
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

/** The error view (DashboardView errorView): shown only when nothing has loaded. */
function HomeError({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="mx-auto flex w-full max-w-[500px] flex-1 flex-col items-center justify-center gap-4 px-10 pb-dock text-center">
      <TriangleAlert className="size-12 text-warning" aria-hidden />
      <p className="text-body font-medium text-text">{t("dashboard.loadError")}</p>
      <p className="text-subheadline text-text-2">{t("common.error.loadFailed")}</p>
      <button type="button" onClick={onRetry} className="pressable rounded-lg bg-brand/10 px-5 py-3 text-subheadline font-medium text-link hover:bg-brand/15">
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

