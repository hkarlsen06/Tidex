import { Link } from "@tanstack/react-router";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@ui-sdk/react/select";
import { CalendarPlus, Check, ChevronDown, CircleAlert } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { BottomDock } from "@/app/BottomDock";
import { WorkSetupPlaceholder } from "@/features/home/WorkSetupPlaceholder";
import { useTabReselect } from "@/app/tabReselect";
import { MonthPager } from "@/features/month/MonthPager";
import { sharedMonth, useSharedMonth } from "@/features/month/store";
import { t, textDirection } from "@/i18n";
import { Button, buttonClass, cn, EmptyState, Page, PageHeader, useIsSplit, useIsWide } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { fade } from "@/ui/motion";
import { popupPanel } from "@/ui/popup";
import { Swap } from "@/ui/Swap";
import { money, monthName } from "./format";
import { PeriodPicker, YearPicker } from "./Pickers";
import { type StatsPeriod, statsPrefs, useStatsPrefs } from "./prefs";
import { SwapContent } from "./parts";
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
  const wide = useIsWide();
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
  const row = (
    <div ref={controlsRef} className="@container/pickers flex items-center gap-2">
      <PeriodPicker period={period} />
      <div className={cn("min-w-[144px] flex-1 [&>div]:max-w-none @max-[22rem]/pickers:[&>div]:px-[2px] @max-[22rem]/pickers:[&>div>button:not([aria-haspopup])]:size-[44px]", wide && "max-w-sm")}>{period === "year" ? <YearPicker /> : <MonthPager className="w-full" />}</div>
    </div>
  );
  // A filter that arrives with the data fades in; one that was there on arrival stays still.
  const [filterOnArrival] = useState(jobs.length > 1);
  const filter =
    jobs.length > 1 && model.kind !== "setup" ? (
      <JobFilter jobs={jobs} jobId={jobId} fadeIn={!filterOnArrival} />
    ) : undefined;

  return (
    <Page width="wide">
      <PageHeader title={t("tabs.stats")} actions={filter} />
      <p className="sr-only" aria-live="polite" data-testid="stats-announcement">
        {announcement}
      </p>
      {/* The pickers leave with the page they control, when it gives way to setup, a first shift or an error. */}
      {!split &&
        (wide ? (
          <Collapse open={showControls}>
            <div className="pb-4">{row}</div>
          </Collapse>
        ) : (
          <AnimatePresence initial={false}>
            {showControls && (
              <BottomDock key="dock">
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1, transition: fade.in }} exit={{ opacity: 0, transition: fade.out }}>
                  {row}
                </motion.div>
              </BottomDock>
            )}
          </AnimatePresence>
        ))}
      <div
        className="mx-auto w-full max-w-[560px] lg:max-w-none"
        style={{ touchAction: "pan-y" }}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (swipe.current = null)}
      >
        {/* Loading and loaded are one page, which swaps its placeholders for figures in place. */}
        <Swap id={model.kind === "loading" ? "ready" : model.kind} resize={false}>
          <SwapContent>
            <Body model={model} period={period} year={year} month={month} controls={split && showControls ? <div className="pb-4">{row}</div> : null} onScrubbingChange={setScrubbing} />
          </SwapContent>
        </Swap>
      </div>
      <div className="pb-dock md:hidden" aria-hidden />
    </Page>
  );
}

function Body({
  model,
  period,
  year,
  month,
  controls,
  onScrubbingChange,
}: {
  model: StatsModel;
  period: StatsPeriod;
  year: number;
  month: number;
  controls: React.ReactNode;
  onScrubbingChange: (scrubbing: boolean) => void;
}) {
  switch (model.kind) {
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
    case "loading":
    case "ready":
      return (
        <StatsContent
          page={model.kind === "ready" ? model.page : null}
          period={period}
          currency={model.kind === "ready" ? model.currency : ""}
          jobId={model.kind === "ready" ? model.jobId : null}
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

/**
 * The job filter (jobFilterMenu): the chosen job as a tinted label with a chevron, like the iOS
 * toolbar menu, so the header holds no form box above the round period pickers.
 */
function JobFilter({ jobs, jobId, fadeIn }: { jobs: { id: string; name: string }[]; jobId: string | null; fadeIn: boolean }) {
  const value = jobId ?? ALL_JOBS;
  const options = [{ value: ALL_JOBS, label: t("jobs.filterAll") }, ...jobs.map((job) => ({ value: job.id, label: job.name }))];
  return (
    <Select
      value={value}
      onValueChange={(next) => typeof next === "string" && statsPrefs.setJob(next === ALL_JOBS ? null : next)}
      items={options}
      presentation="auto"
    >
      <SelectTrigger
        aria-label={t("jobs.filterTitle")}
        className={cn(
          "-me-3 inline-flex h-auto min-h-11 max-w-[45vw] min-w-0 items-center gap-1 rounded-full border-0 bg-transparent px-3 text-subheadline font-semibold text-link transition-colors after:hidden hover:bg-brand/10 active:bg-brand/15",
          fadeIn && "animate-fade-in",
        )}
      >
        <SelectValue className="truncate" />
        <ChevronDown className="size-4 shrink-0" aria-hidden />
      </SelectTrigger>
      {/* Glass as a menu over the page; opaque as a phone sheet, where the page would show through. */}
      <SelectContent align="end" className={cn(popupPanel, "min-w-48 data-[presentation=sheet]:bg-surface")}>
        {options.map((o) => (
          <SelectItem
            key={o.value}
            value={o.value}
            className="flex min-h-11 cursor-default items-center gap-2 rounded-md px-3 text-body text-text transition-colors duration-100 data-highlighted:bg-text/6 active:bg-text/10"
          >
            <span className="flex-1">{o.label}</span>
            {o.value === value && <Check className="size-4 text-link" aria-hidden />}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
