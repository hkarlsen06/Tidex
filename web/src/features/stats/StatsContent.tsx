import { Link } from "@tanstack/react-router";
import { Plus, Share } from "lucide-react";
import { sharedMonth } from "@/features/month/store";
import { monthBounds } from "@/features/month/store";
import { t } from "@/i18n";
import { cn } from "@/ui";
import { Hero } from "./Hero";
import { monthName } from "./format";
import { MonthsLedger } from "./MonthsLedger";
import { PaceChart } from "./PaceChart";
import { SECTION_GAP } from "./parts";
import type { MonthPage, YearPage } from "./useStatsModel";
import { EmploymentSection, YearSection } from "./YearSection";
import { WeeksGrid } from "./WeeksGrid";

/** The Stats drawing for one month or one year: the hero, then what each page adds under it. */
export function StatsContent({
  page,
  currency,
  year,
  month,
  onSelectMonth,
  onScrubbingChange,
}: {
  page: MonthPage | YearPage;
  currency: string;
  /** The displayed year and month, from the shared month. */
  year: number;
  month: number;
  onSelectMonth: (month: { year: number; month: number }) => void;
  onScrubbingChange: (scrubbing: boolean) => void;
}) {
  const hasShifts = page.lattice.metrics.shifts > 0;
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
  const exportRow = (
    <ActionRow
      to="/settings/data"
      search={{ from: range.from, to: range.to }}
      title={t("data.export.pdf.button")}
      detail={range.label}
      icon={<Share className="size-5" aria-hidden />}
      testId="stats-export"
    />
  );

  return (
    <div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-16">
      <div>
        <Hero hero={page.lattice.hero} metrics={page.lattice.metrics} currency={currency} />
        {page.period === "month" && (
          <div className={SECTION_GAP}>
            <YearSection year={page.lattice.year} currency={currency} onSelectMonth={(m) => onSelectMonth({ year: page.lattice.year.year, month: m })} />
          </div>
        )}
      </div>
      <div className={cn(SECTION_GAP, "lg:mt-0 lg:pt-6")}>
        {hasShifts ? (
          <div className="flex flex-col gap-[72px]">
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
  search,
  title,
  detail,
  icon,
  onClick,
  testId,
}: {
  to: "/add" | "/settings/data";
  search?: { from: string; to: string };
  title: string;
  detail?: string;
  icon: React.ReactNode;
  onClick?: () => void;
  testId: string;
}) {
  return (
    <Link
      to={to}
      search={search as never}
      onClick={onClick}
      className="flex min-h-14 items-center gap-3 border-t border-separator py-4 text-body font-medium text-link"
      data-testid={testId}
    >
      <span className="flex-1">{title}</span>
      {detail && <span className="truncate text-subheadline font-normal text-text-2">{detail}</span>}
      {icon}
    </Link>
  );
}
