import { Link } from "@tanstack/react-router";
import { CalendarPlus, CircleAlert } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { WorkSetupPlaceholder } from "@/features/home/WorkSetupPlaceholder";
import { useTabReselect } from "@/app/tabReselect";
import { MonthPager } from "@/features/month/MonthPager";
import { sharedMonth, useSharedMonth } from "@/features/month/store";
import { t, textDirection } from "@/i18n";
import { Button, buttonClass, cn, EmptyState, Page, PageHeader, Select, Skeleton, useIsSplit } from "@/ui";
import { money, monthName } from "./format";
import { PeriodPicker, YearPicker } from "./Pickers";
import { type StatsPeriod, statsPrefs, useStatsPrefs } from "./prefs";
import { StatsContent } from "./StatsContent";
import { type StatsModel, useStatsModel } from "./useStatsModel";

const ALL_JOBS = "__all__";
const SWIPE_PX = 60;
const EDGE_PX = 24;

/** The Stats tab: one month or one year of pay, with the period, month and job controls. */
export function StatsScreen() {
  const model = useStatsModel();
  const { period } = useStatsPrefs();
  const { year, month } = useSharedMonth();
  const reduceMotion = useReducedMotion();
  const [scrubbing, setScrubbing] = useState(false);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const split = useIsSplit();
  const controlsRef = useRef<HTMLDivElement>(null);

  // Tapping the Stats tab again scrolls up first, then goes to this month (handleTabReselected).
  useTabReselect("stats", () => {
    if (window.scrollY > 8) window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
    else sharedMonth.goToCurrent();
  });

  // A new period starts at the top, as on iOS.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
  }, [period, reduceMotion]);

  const step = useCallback(
    (direction: 1 | -1) => {
      if (period === "year") sharedMonth.goTo(year + direction, month);
      else if (direction === 1) sharedMonth.goToNext();
      else sharedMonth.goToPrevious();
    },
    [period, year, month],
  );

  const showControls = model.kind === "ready" || model.kind === "loading";
  const jobs = model.kind === "ready" || model.kind === "firstShift" || model.kind === "error" ? model.jobs : [];
  const jobId = model.kind === "ready" ? model.jobId : null;

  const announcement =
    model.kind === "ready"
      ? model.page.period === "month"
        ? [monthName({ year, month }, true), money(model.page.lattice.hero.amount, model.currency)].join(", ")
        : [String(year), money(model.page.lattice.hero.amount, model.currency)].join(", ")
      : "";

  function onPointerDown(event: React.PointerEvent) {
    if (event.pointerType !== "touch" || scrubbing) return;
    // The month and year pickers swipe on their own.
    if (controlsRef.current?.contains(event.target as Node)) return;
    if (event.clientX < EDGE_PX || event.clientX > window.innerWidth - EDGE_PX) return;
    swipe.current = { x: event.clientX, y: event.clientY };
  }
  function onPointerUp(event: React.PointerEvent) {
    const start = swipe.current;
    swipe.current = null;
    if (!start || scrubbing) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const forward = textDirection() === "rtl" ? dx > 0 : dx < 0;
    step(forward ? 1 : -1);
  }

  // Side by side, the controls head the left column, as the view switch does on Schedule.
  const controls = showControls ? (
    <div
      ref={controlsRef}
      className={cn(
        "fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-xl items-center gap-2 px-4 pb-2",
        "md:static md:z-auto md:mx-0 md:max-w-none md:px-0 md:pb-4",
      )}
    >
      <PeriodPicker period={period} />
      <div className="min-w-0 flex-1 md:max-w-sm [&>div]:max-w-none">{period === "year" ? <YearPicker /> : <MonthPager className="w-full" />}</div>
    </div>
  ) : null;

  return (
    <Page width="wide">
      <PageHeader title={t("tabs.stats")} actions={jobs.length > 1 && model.kind !== "setup" ? <JobFilter jobs={jobs} jobId={jobId} /> : undefined} />
      <p className="sr-only" aria-live="polite" data-testid="stats-announcement">
        {announcement}
      </p>
      {!split && controls}
      <div
        className="mx-auto w-full max-w-[560px] lg:max-w-none"
        style={{ touchAction: "pan-y" }}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (swipe.current = null)}
      >
        <Body model={model} year={year} month={month} controls={split ? controls : null} onScrubbingChange={setScrubbing} />
      </div>
      <div className="h-20 md:hidden" aria-hidden />
    </Page>
  );
}

function Body({
  model,
  year,
  month,
  controls,
  onScrubbingChange,
}: {
  model: StatsModel;
  year: number;
  month: number;
  controls: React.ReactNode;
  onScrubbingChange: (scrubbing: boolean) => void;
}) {
  switch (model.kind) {
    case "loading":
      return (
        <>
          {controls}
          <StatsSkeleton />
        </>
      );
    case "setup":
      return <WorkSetupPlaceholder />;
    case "firstShift":
      return (
        <EmptyState
          icon={CalendarPlus}
          title={t("firstShift.prompt.title")}
          message={t("firstShift.prompt.message")}
          action={
            <Link to="/add" className={buttonClass("primary")} data-testid="stats-first-shift">
              {t("shifts.empty.addShift")}
            </Link>
          }
        />
      );
    case "error":
      return (
        <EmptyState
          icon={CircleAlert}
          title={t("stats.error.computationFailed")}
          action={
            <Button onClick={model.retry}>{t("common.retry")}</Button>
          }
        />
      );
    case "ready":
      return (
        <StatsContent
          page={model.page}
          currency={model.currency}
          year={year}
          month={month}
          controls={controls}
          onScrubbingChange={onScrubbingChange}
          onSelectMonth={(target) => {
            // A month row on the year page opens that month on the month page.
            sharedMonth.goTo(target.year, target.month);
            statsPrefs.setPeriod("month" satisfies StatsPeriod);
          }}
        />
      );
  }
}

function JobFilter({ jobs, jobId }: { jobs: { id: string; name: string }[]; jobId: string | null }) {
  return (
    <Select
      label={t("jobs.filterTitle")}
      hideLabel
      className="w-44 max-w-[45vw]"
      value={jobId ?? ALL_JOBS}
      onValueChange={(next) => statsPrefs.setJob(next === ALL_JOBS ? null : next)}
      options={[{ value: ALL_JOBS, label: t("jobs.filterAll") }, ...jobs.map((job) => ({ value: job.id, label: job.name }))]}
    />
  );
}

function StatsSkeleton() {
  return (
    <div role="status" aria-label={t("web.stats.loading")} className="flex flex-col items-center gap-3 pt-8">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-16 w-64" />
      <Skeleton className="h-4 w-52" />
      <div className="mt-8 grid w-full grid-cols-3 gap-4">
        <Skeleton className="h-12" />
        <Skeleton className="h-12" />
        <Skeleton className="h-12" />
      </div>
      <Skeleton className="mt-16 h-40 w-full" />
    </div>
  );
}
