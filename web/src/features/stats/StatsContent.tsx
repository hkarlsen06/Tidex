import { Link } from "@tanstack/react-router";
import { Plus, Share } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { shareBuiltFile } from "@/features/data/deliver";
import { useShiftExport } from "@/features/data/useShiftExport";
import { sharedMonth } from "@/features/month/store";
import { monthBounds } from "@/features/month/store";
import { t } from "@/i18n";
import { cn, Skeleton, Spinner, toast } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { fade } from "@/ui/motion";
import { Swap } from "@/ui/Swap";
import { Hero } from "./Hero";
import { monthName } from "./format";
import { MonthsLedger } from "./MonthsLedger";
import { PaceChart } from "./PaceChart";
import { fadeHidden, SECTION_GAP, SECTION_PAD, SwapContent } from "./parts";
import type { StatsPeriod } from "./prefs";
import type { MonthPage, YearPage } from "./useStatsModel";
import { EmploymentSection, YearSection } from "./YearSection";
import { WeeksGrid } from "./WeeksGrid";

/** Whether the page is scrolled down, as StatsView's onScrollGeometryChange reads it. */
function useScrolledDown() {
  const [scrolledDown, setScrolledDown] = useState(() => window.scrollY > 1);
  useEffect(() => {
    const read = () => setScrolledDown(window.scrollY > 1);
    window.addEventListener("scroll", read, { passive: true });
    return () => window.removeEventListener("scroll", read);
  }, []);
  return scrolledDown;
}

/** The Stats drawing for one month or one year: the hero, then what each page adds under it. */
export function StatsContent({
  page,
  period,
  currency,
  year,
  month,
  controls,
  onSelectMonth,
  onScrubbingChange,
}: {
  /** Null while the data loads, which draws placeholders in the page's shape. */
  page: MonthPage | YearPage | null;
  /** The chosen period, which is the page's once it has loaded. */
  period: StatsPeriod;
  currency: string;
  /** The displayed year and month, from the shared month. */
  year: number;
  month: number;
  /** The period and month pickers, when they head the left column. */
  controls?: React.ReactNode;
  onSelectMonth: (month: { year: number; month: number }) => void;
  onScrubbingChange: (scrubbing: boolean) => void;
}) {
  const hasShifts = (page?.lattice.metrics.shifts ?? 0) > 0;
  // Landing on an empty period while scrolled down keeps the hidden sections' space so the page
  // holds still, until the page is back at the top (StatsView.keepsDetailSpace).
  const scrolledDown = useScrolledDown();
  const keepsSpace = useRef<boolean | null>(null);
  if (hasShifts) keepsSpace.current = null;
  else if (!scrolledDown) keepsSpace.current = false;
  else if (keepsSpace.current === null) keepsSpace.current = true;
  const showDetails = hasShifts || keepsSpace.current === true;
  // Content that replaces the placeholders fades in; content that was there from the start does not.
  const [loadedLate] = useState(page === null);
  const shown = page === null ? "skeleton" : "content";
  const reveal = page !== null && loadedLate ? "animate-fade-in" : undefined;
  const range =
    period === "month"
      ? { from: monthBounds(year, month).start, to: monthBounds(year, month).end, label: monthName({ year, month }, true) }
      : { from: `${year}-01-01`, to: `${year}-12-31`, label: String(year) };
  const today = new Date();
  const isCurrentMonth = today.getFullYear() === year && today.getMonth() + 1 === month;

  const addShift = (
    <ActionRow
      to="/add"
      title={t("shifts.empty.addShift")}
      icon={<Plus className="size-5" aria-hidden />}
      onClick={() => sharedMonth.setPreselectedDate(period === "month" && !isCurrentMonth ? monthBounds(year, month).start : null)}
      testId="stats-add-shift"
    />
  );
  // The PDF of the shown period, exported at once as iOS does (StatsContent.exportShifts).
  const exporter = useShiftExport({ from: range.from, to: range.to });
  const exportError = exporter.error;
  useEffect(() => {
    if (exportError) {
      toast.error(exportError);
      exporter.clearError();
    }
  }, [exportError, exporter.clearError]);
  const exporting = exporter.busy === "pdf";
  const exportRow = (
    <ActionRow
      title={t("data.export.pdf.button")}
      detail={range.label}
      icon={
        // The spinner takes the icon's place in a crossfade, in a box of the icon's size.
        <span className="grid size-5 shrink-0 *:[grid-area:1/1]">
          <Share className={cn("size-5", fadeHidden(exporting))} aria-hidden />
          {exporting && <Spinner className="animate-fade-in text-link" label={t("data.export.pdf.button")} />}
        </span>
      }
      onClick={() => void exporter.run("pdf").then((file) => file && shareBuiltFile(file))}
      disabled={!exporter.canExport}
      testId="stats-export"
    />
  );

  // The details fold away for an empty period, or fade where they stand while the page keeps
  // their space; either way the way to add a shift takes their place at the top.
  const details =
    page === null ? (
      <DetailsSkeleton period={period} />
    ) : (
      <div className="relative min-h-14">
        <Collapse open={showDetails}>
          <div className={cn("flex flex-col gap-12 sm:gap-14", fadeHidden(!hasShifts))} inert={!hasShifts} aria-hidden={!hasShifts || undefined}>
            {/* The period's own sections crossfade on a switch, and the export row under them slides. */}
            <Swap id={page.period}>
              <SwapContent className="flex flex-col gap-12 sm:gap-14">
                {page.period === "month" ? (
                  <>
                    <PaceChart pace={page.lattice.pace} currency={currency} onScrubbingChange={onScrubbingChange} />
                    <WeeksGrid weeks={page.lattice.weeks} currency={currency} />
                  </>
                ) : (
                  <>
                    <MonthsLedger months={page.lattice.months} currency={currency} onSelectMonth={(m) => onSelectMonth({ year: page.lattice.year, month: m })} />
                    <EmploymentSection year={page.lattice.year} currentMonth={page.lattice.currentMonth} employment={page.lattice.employment} />
                  </>
                )}
              </SwapContent>
            </Swap>
            {exportRow}
          </div>
        </Collapse>
        <AnimatePresence initial={false}>
          {!hasShifts && (
            <motion.div
              key="add-shift"
              className="absolute inset-x-0 top-0"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: fade.in }}
              exit={{ opacity: 0, transition: fade.out }}
            >
              {addShift}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );

  return (
    // Side by side as on Schedule: the summary keeps a fixed column and stays in view while the
    // details scroll beside it.
    <div className="lg:grid lg:grid-cols-[minmax(0,26rem)_minmax(20rem,1fr)] lg:items-start lg:gap-x-10">
      <div className="min-w-0 lg:sticky lg:top-[calc(1rem+var(--banner-h,0px))]">
        {controls}
        {/* Keyed, so the loaded page replaces the placeholders whole and nothing under them shifts. */}
        <div key={shown} className={reveal}>
          {page === null ? <HeroSkeleton /> : <Hero hero={page.lattice.hero} metrics={page.lattice.metrics} currency={currency} />}
          {/* On iOS the year chart belongs to the month page, so a period switch folds it away. */}
          <Collapse open={period === "month"}>
            <div className={SECTION_PAD}>
              {page === null ? (
                <YearSkeleton />
              ) : (
                page.period === "month" && (
                  <YearSection year={page.lattice.year} currency={currency} onSelectMonth={(m) => onSelectMonth({ year: page.lattice.year.year, month: m })} />
                )
              )}
            </div>
          </Collapse>
        </div>
      </div>
      <div key={shown} className={cn(SECTION_GAP, "lg:mt-0", reveal)}>
        {details}
      </div>
    </div>
  );
}

/** The hero's lines at their real heights, so the page keeps its shape when the figures arrive. */
function HeroSkeleton() {
  return (
    <div role="status" aria-label={t("web.stats.loading")} className="flex flex-col items-center pt-4 sm:pt-6">
      <div aria-hidden className="mb-2 flex h-[1.35em] items-center text-subheadline">
        <Skeleton className="h-3.5 w-36" />
      </div>
      {/* The rolling number is 1.3 times its font size tall. */}
      <div aria-hidden className="flex h-[1.3em] items-center text-[clamp(2.75rem,15vw,4.5rem)] leading-none">
        <Skeleton className="h-[0.8em] w-[3.6em] rounded-sm" />
      </div>
      <div aria-hidden className="mt-2 flex h-[1.35em] items-center text-subheadline">
        <Skeleton className="h-3.5 w-28" />
      </div>
      <div aria-hidden className="mt-2 h-[1.35em] text-subheadline" />
      <div aria-hidden className="mt-6 grid w-full grid-cols-3 gap-2 sm:mt-8 sm:gap-4">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex flex-col items-center gap-0.5">
            <div className="flex h-7 items-center">
              <Skeleton className="h-5 w-12" />
            </div>
            <div className="flex h-[18px] items-center">
              <Skeleton className="h-3 w-10" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** The year chart's header, plot and month letters. */
function YearSkeleton() {
  return (
    <div aria-hidden className="h-[307px]">
      <Skeleton className="h-3 w-12" />
      <Skeleton className="mt-4 h-5 w-3/4" />
      <Skeleton className="mt-[52px] h-[148px] w-full rounded-sm" />
      <Skeleton className="mt-3 h-3 w-full" />
    </div>
  );
}

/** The month's pace chart, or the year's ledger, under its header. */
function DetailsSkeleton({ period }: { period: StatsPeriod }) {
  return (
    <div aria-hidden>
      <Skeleton className="h-3 w-16" />
      <Skeleton className="mt-4 h-5 w-2/3" />
      <Skeleton className={cn("mt-[52px] w-full rounded-sm", period === "month" ? "h-[220px]" : "h-[576px]")} />
    </div>
  );
}

/** A full-width text action under a hairline, with what it acts on at the trailing edge. */
function ActionRow({
  to,
  title,
  detail,
  icon,
  onClick,
  disabled,
  testId,
}: {
  to?: "/add";
  title: string;
  detail?: string;
  icon: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  testId: string;
}) {
  // A plain iOS button: the row dims while pressed.
  const className =
    "flex min-h-14 w-full items-center gap-3 border-t border-separator py-4 text-start text-body font-medium text-link transition-opacity not-disabled:hover:opacity-80 not-disabled:active:opacity-50 not-disabled:active:duration-100 disabled:opacity-60";
  const content = (
    <>
      <span className="min-w-0 flex-1 wrap-anywhere">{title}</span>
      {detail && <span className="tabular max-w-[50%] text-end text-subheadline font-normal wrap-anywhere text-text-2">{detail}</span>}
      {icon}
    </>
  );
  if (!to) {
    return (
      <button type="button" onClick={onClick} disabled={disabled} className={className} data-testid={testId}>
        {content}
      </button>
    );
  }
  return (
    <Link to={to} onClick={onClick} className={className} data-testid={testId}>
      {content}
    </Link>
  );
}
