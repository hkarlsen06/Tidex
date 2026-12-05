import { Link } from "@tanstack/react-router";
import { Plus, Share } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { shareBuiltFile } from "@/features/data/deliver";
import { useShiftExport } from "@/features/data/useShiftExport";
import { sharedMonth } from "@/features/month/store";
import { monthBounds } from "@/features/month/store";
import { t } from "@/i18n";
import { cn, Spinner, toast } from "@/ui";
import { Hero } from "./Hero";
import { monthName } from "./format";
import { MonthsLedger } from "./MonthsLedger";
import { PaceChart } from "./PaceChart";
import { SECTION_GAP } from "./parts";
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
  currency,
  year,
  month,
  controls,
  onSelectMonth,
  onScrubbingChange,
}: {
  page: MonthPage | YearPage;
  currency: string;
  /** The displayed year and month, from the shared month. */
  year: number;
  month: number;
  /** The period and month pickers, when they head the left column. */
  controls?: React.ReactNode;
  onSelectMonth: (month: { year: number; month: number }) => void;
  onScrubbingChange: (scrubbing: boolean) => void;
}) {
  const hasShifts = page.lattice.metrics.shifts > 0;
  // Landing on an empty period while scrolled down keeps the hidden sections' space so the page
  // holds still, until the page is back at the top (StatsView.keepsDetailSpace).
  const scrolledDown = useScrolledDown();
  const keepsSpace = useRef<boolean | null>(null);
  if (hasShifts) keepsSpace.current = null;
  else if (!scrolledDown) keepsSpace.current = false;
  else if (keepsSpace.current === null) keepsSpace.current = true;
  const showDetails = hasShifts || keepsSpace.current === true;
  const range =
    page.period === "month"
      ? { from: monthBounds(year, month).start, to: monthBounds(year, month).end, label: monthName({ year, month }, true) }
      : { from: `${year}-01-01`, to: `${year}-12-31`, label: String(year) };
  const today = new Date();
  const isCurrentMonth = today.getFullYear() === year && today.getMonth() + 1 === month;

  const addShift = (
    <ActionRow
      to="/add"
      title={t("shifts.empty.addShift")}
      icon={<Plus className="size-5" aria-hidden />}
      onClick={() => sharedMonth.setPreselectedDate(page.period === "month" && !isCurrentMonth ? monthBounds(year, month).start : null)}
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
      icon={exporting ? <Spinner className="text-link" label={t("data.export.pdf.button")} /> : <Share className="size-5" aria-hidden />}
      onClick={() => void exporter.run("pdf").then((file) => file && shareBuiltFile(file))}
      disabled={!exporter.canExport}
      testId="stats-export"
    />
  );

  return (
    // Side by side as on Schedule: the summary keeps a fixed column and stays in view while the
    // details scroll beside it.
    <div className="lg:grid lg:grid-cols-[minmax(0,26rem)_minmax(20rem,1fr)] lg:items-start lg:gap-x-8">
      <div className="lg:sticky lg:top-4">
        {controls}
        <Hero hero={page.lattice.hero} metrics={page.lattice.metrics} currency={currency} />
        {page.period === "month" && (
          <div className={SECTION_GAP}>
            <YearSection year={page.lattice.year} currency={currency} onSelectMonth={(m) => onSelectMonth({ year: page.lattice.year.year, month: m })} />
          </div>
        )}
      </div>
      <div className={cn(SECTION_GAP, "lg:mt-0")}>
        {showDetails ? (
          <div className="relative">
            <div className={cn("flex flex-col gap-[72px]", !hasShifts && "invisible")} inert={!hasShifts} aria-hidden={!hasShifts || undefined}>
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
              {exportRow}
            </div>
            {!hasShifts && <div className="absolute inset-x-0 top-0">{addShift}</div>}
          </div>
        ) : (
          addShift
        )}
      </div>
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
  const className = "flex min-h-14 w-full items-center gap-3 border-t border-separator py-4 text-start text-body font-medium text-link disabled:opacity-60";
  const content = (
    <>
      <span className="flex-1">{title}</span>
      {detail && <span className="truncate text-subheadline font-normal text-text-2">{detail}</span>}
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
