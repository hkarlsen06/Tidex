import { Info, Star } from "lucide-react";
import { AnimatePresence, motion, useIsPresent } from "motion/react";
import { type ReactNode, useId, useState } from "react";
import { currentLocale, t, tx } from "@/i18n";
import { cn, Sheet } from "@/ui";
import { useCompactLabels } from "@/ui/useCompactLabels";
import { FittedNumber } from "@/ui/FittedNumber";
import { fade } from "@/ui/motion";
import { compact, count, monthLetters, percent, shortMonthName } from "./format";
import type { Employment, EmploymentAverage } from "./lattice";

// Pieces the Stats sections share.

/** The vertical rhythm of the page (StatsRhythm): whitespace separates the sections. */
export const SECTION_GAP = "mt-12 sm:mt-14";
/** The same gap as padding, for a box that opens and closes, where a margin would spill out of it. */
export const SECTION_PAD = "pt-10 sm:pt-14";
export const HEADER_TO_BODY = "mt-5 sm:mt-7";
export const ROW_HEIGHT = 48;

export function RowTotal({ best, children }: { best: boolean; children: ReactNode }) {
  return (
    <FittedNumber align="end" className={cn("text-footnote tabular-nums", best && "font-semibold")}>
      {best && <Star className="me-0.5 size-2.5 self-center fill-current" aria-hidden />}
      {children}
    </FittedNumber>
  );
}

/** Hides something in place, keeping its space: it fades out in 150 ms and back in over 200 ms. */
export const fadeHidden = (hidden: boolean) =>
  cn("transition-[opacity,visibility] duration-200", hidden && "invisible opacity-0 duration-150 ease-in");

/**
 * What a Swap or Collapse shows. While it fades out it takes no focus, clicks or screen reader
 * attention, so the page never offers two copies of a control, or a control that is going away.
 */
export function SwapContent({ children, className }: { children: ReactNode; className?: string }) {
  const present = useIsPresent();
  return (
    <div className={className} inert={!present} aria-hidden={!present || undefined}>
      {children}
    </div>
  );
}

/**
 * A line of text that crossfades when `id` changes, as SwiftUI crossfades a Text inside an
 * animation. Both texts share one grid cell while they cross, so neither moves.
 */
export function FadeText({ id, children, className }: { id: string; children: ReactNode; className?: string }) {
  return (
    <span className={cn("grid", className)}>
      <AnimatePresence initial={false}>
        <FadeTextItem key={id}>{children}</FadeTextItem>
      </AnimatePresence>
    </span>
  );
}

function FadeTextItem({ children }: { children: ReactNode }) {
  const present = useIsPresent();
  return (
    <motion.span
      className="[grid-area:1/1]"
      aria-hidden={!present || undefined}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: fade.in }}
      exit={{ opacity: 0, transition: fade.out }}
    >
      {children}
    </motion.span>
  );
}

/** A section's small title and the one sentence that says what its drawing shows. */
export function SectionHeader({
  title,
  sentence,
  sentenceKey,
  trailing,
  className,
}: {
  title: ReactNode;
  sentence: ReactNode;
  /** What the sentence says, so a new one crossfades in. */
  sentenceKey: string;
  trailing?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("flex flex-col gap-2", className)}>
      <div className="flex min-h-5 flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-caption text-text-3">
        <h2 className="font-semibold tracking-[0.12em] uppercase">{title}</h2>
        {trailing}
      </div>
      <p className="min-h-[1.25em] text-title3 font-semibold text-balance text-text [&_strong]:font-semibold">
        <FadeText id={sentenceKey} className="*:first-letter:uppercase">
          {sentence}
        </FadeText>
      </p>
    </header>
  );
}

/** A scale value set in line with the dashed line it names, in SVG. */
export function ScaleLabel({ x, y, text, className, anchor = "start" }: { x: number; y: number; text: string; className?: string; anchor?: "start" | "end" }) {
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      dominantBaseline="central"
      aria-hidden
      className={cn("fill-text-3 text-[11px] tabular-nums [paint-order:stroke] stroke-background stroke-[3px]", className)}
    >
      {text}
    </text>
  );
}

export const scaleText = compact;

/** The month letters under a year's columns. The focus month is bold and the real current month has a blue mark. */
export function MonthLetters({ focus, currentMonth }: { focus: number | null; currentMonth: number | null }) {
  const { row, compact } = useCompactLabels(2);
  return (
    <div ref={row} aria-hidden className="grid grid-cols-12 text-caption2">
      {monthLetters().map((letter, index) => (
        <span
          key={index}
          className={cn(
            "relative min-w-0 overflow-x-clip text-center whitespace-nowrap",
            index + 1 === focus ? "font-bold text-text" : "font-medium text-text-3",
          )}
        >
          <span className={cn("inline-block w-max", compact && "invisible absolute start-0")}>{letter}</span>
          {compact && <span className="tabular-nums">{count(index + 1)}</span>}
          {index + 1 === currentMonth && <span className="absolute inset-x-0 -bottom-0.5 mx-auto h-0.5 w-2.5 rounded-full bg-link" />}
        </span>
      ))}
    </div>
  );
}

/**
 * What a chart says, as a table for screen readers. A table grows to fit its cells whatever its
 * width, so the 1 px clip goes on a wrapper.
 */
export function ChartTable({ caption, head, rows }: { caption: string; head: string[]; rows: string[][] }) {
  return (
    <div className="sr-only">
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr>
            {head.map((cell) => (
              <th key={cell} scope="col">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              {row.map((cell, i) => (i === 0 ? <th key={i} scope="row">{cell}</th> : <td key={i}>{cell}</td>))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The employment line and a counted dot in small, as the legend for the line over the bars. */
export function EmploymentSwatch() {
  return (
    <svg aria-hidden width="14" height="8" viewBox="0 0 14 8" className="shrink-0 text-employment">
      <line x1="0" x2="14" y1="4" y2="4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="7" cy="4" r="3" fill="currentColor" />
    </svg>
  );
}

/** "avg 54,1% jan.-okt.", with the percent in the employment color. */
export function averageText(average: EmploymentAverage): ReactNode {
  if (average.kind === "noCompletedMonths") return t("stats.year.noCompletedMonths");
  const year = new Date().getFullYear();
  const range = average.range
    ? average.range.first === average.range.last
      ? shortMonthName({ year, month: average.range.first })
      : `${shortMonthName({ year, month: average.range.first })}-${shortMonthName({ year, month: average.range.last })}`
    : null;
  const value = percent(average.value);
  return (
    <span className="[&_strong]:font-semibold [&_strong]:text-employment">
      {range ? tx("stats.year.average", value, range) : tx("stats.year.averageAll", value)}
    </span>
  );
}

/** The (i) beside the employment text: a popover on wide screens and an alert on small ones, here one dialog. */
export function EmploymentInfoButton({ fullTimeHoursPerWeek }: { fullTimeHoursPerWeek: number }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const hours = new Intl.NumberFormat(currentLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(fullTimeHoursPerWeek);
  return (
    <>
      <button
        type="button"
        aria-label={t("stats.accessibility.employmentInfo")}
        aria-haspopup="dialog"
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(true)}
        className="press-control -m-2.5 grid size-11 shrink-0 place-items-center rounded-full text-text-3 hover:bg-text/5 hover:text-text"
      >
        <Info className="size-[18px]" aria-hidden />
      </button>
      <Sheet open={open} onOpenChange={setOpen} title={t("stats.charts.employment.title")} size="sm">
        <p id={id} className="pb-2 text-subheadline text-text-2">
          {t("stats.charts.employment.info", hours)}
        </p>
      </Sheet>
    </>
  );
}

/** Scale of the employment line: where 0 and 100 percent sit in a plot of the given height. */
export type EmploymentScale = { height: number; top: number; bottom: number };
export const STANDALONE_SCALE: EmploymentScale = { height: 92, top: 24, bottom: 86 };
export const employmentY = (scale: EmploymentScale, value: number) =>
  scale.bottom - (Math.min(Math.max(value, 0), 100) / 100) * (scale.bottom - scale.top);

/** The employment line and its month dots, drawn over a plot as wide as `width`. */
export function EmploymentMarks({
  months,
  values,
  width,
  scale,
  lineClass = "text-text-3",
  marksEmptyMonths = true,
}: {
  months: Employment[];
  /** The months' values as they glide, in step with `months`. */
  values: number[];
  width: number;
  scale: EmploymentScale;
  lineClass?: string;
  marksEmptyMonths?: boolean;
}) {
  const column = width / months.length;
  const x = (index: number) => (index + 0.5) * column;
  const y = (index: number) => employmentY(scale, values[index] ?? 0);
  return (
    <g aria-hidden className={lineClass}>
      {months.slice(0, -1).map((month, index) =>
        month.kind !== "noShifts" && months[index + 1]!.kind !== "noShifts" ? (
          <line key={index} x1={x(index)} y1={y(index)} x2={x(index + 1)} y2={y(index + 1)} stroke="currentColor" strokeWidth="1.5" />
        ) : null,
      )}
      {months.map((month, index) => (
        <g key={index}>
          {marksEmptyMonths && month.kind === "noShifts" && <circle cx={x(index)} cy={employmentY(scale, 0)} r="1.5" className="fill-text-3" opacity="0.5" />}
          {month.kind !== "noShifts" && (
            <circle
              cx={x(index)}
              cy={y(index)}
              r="4"
              strokeWidth="2"
              className={cn("text-employment", month.kind === "counted" ? "fill-employment stroke-background" : "fill-background stroke-employment")}
            />
          )}
        </g>
      ))}
    </g>
  );
}
