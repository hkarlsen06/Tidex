import { useEffect, useId, useMemo, useRef, useState } from "react";
import { t } from "@/i18n";
import { cn } from "@/ui";
import { compact, dayAndMonth, money, monthName, shortMonthName } from "./format";
import { sentenceCase } from "@/ui/format";
import { DAY_SLOTS, type Pace, type PaceSeries } from "./lattice";
import { useReveal, useTweened, useWidth } from "./motion";
import { ChartTable, fadeHidden, HEADER_TO_BODY, ScaleLabel, SectionHeader } from "./parts";

const HEIGHT = 220;
const TOP = 14;
const GUTTER = 32;
const TICK_DAYS = [1, 7, 14, 21, 28];
const HOLD_MS = 200;
const RESERVED = "grid max-w-full *:[grid-area:1/1] after:invisible after:[grid-area:1/1] after:content-[attr(data-reserve)]";
const MARK_FADE = "transition-opacity duration-200 motion-reduce:transition-none";

/** The month's cumulative pay against the month before, day by day. */
export function PaceChart({ pace, currency, onScrubbingChange }: { pace: Pace; currency: string; onScrubbingChange?: (scrubbing: boolean) => void }) {
  const frame = useRef<HTMLDivElement>(null);
  const width = useWidth(frame);
  const [scrub, setScrub] = useState<number | null>(null);
  const [keyDay, setKeyDay] = useState<number | null>(null);
  const alone = pace.headline.kind === "alone";
  const isToday = pace.reference.kind === "today";
  const selected = scrub ?? keyDay;
  const lineDay = selected === null ? null : Math.min(selected, pace.dayCount);
  const readoutDay = lineDay ?? pace.reference.day;
  // The scrub line fades out where it was last drawn.
  const lastLineDay = useRef(lineDay ?? 1);
  if (lineDay !== null) lastLineDay.current = lineDay;

  const monthKey = `${pace.month.year}-${pace.month.month}`;
  useEffect(() => {
    setKeyDay(null);
    setScrub(null);
  }, [monthKey]);
  useEffect(() => onScrubbingChange?.(scrub !== null), [scrub, onScrubbingChange]);
  useEffect(() => () => onScrubbingChange?.(false), [onScrubbingChange]);

  const focusValues = useTweened(pace.focus.values);
  const previousValues = useTweened(pace.previous.values);
  const [yMax] = useTweened([pace.yMax]);
  const reveal = useReveal();
  const clipId = useId();

  const slot = width / DAY_SLOTS;
  const x = (day: number) => (day - 0.5) * slot;
  const y = (value: number) => TOP + (1 - (yMax! > 0 ? Math.min(Math.max(value / yMax!, 0), 1) : 0)) * (HEIGHT - TOP - 1);
  const dayAt = (clientX: number) => {
    const left = frame.current?.getBoundingClientRect().left ?? 0;
    return Math.min(Math.max(Math.floor((clientX - left) / slot) + 1, 1), pace.dayCount);
  };

  // Touch and hold, then drag. A mouse reads a day as soon as it hovers over the plot.
  const hold = useRef<{ timer: number; x: number; active: boolean } | null>(null);
  const plot = useRef<SVGSVGElement>(null);
  useEffect(() => {
    // Scrolling must stop once a hold has begun, and React's touch handlers are passive.
    const element = plot.current;
    if (!element) return;
    const block = (event: TouchEvent) => {
      if (hold.current?.active) event.preventDefault();
    };
    element.addEventListener("touchmove", block, { passive: false });
    return () => {
      element.removeEventListener("touchmove", block);
      window.clearTimeout(hold.current?.timer);
      hold.current = null;
    };
  }, [monthKey]);

  function onPointerDown(event: React.PointerEvent) {
    if (event.pointerType === "mouse") {
      setScrub(dayAt(event.clientX));
      return;
    }
    if (!event.isPrimary) return;
    window.clearTimeout(hold.current?.timer);
    const start = { timer: 0, x: event.clientX, active: false };
    start.timer = window.setTimeout(() => {
      start.active = true;
      setScrub(dayAt(start.x));
    }, HOLD_MS);
    hold.current = start;
  }
  function onPointerMove(event: React.PointerEvent) {
    if (event.pointerType === "mouse") {
      setScrub(dayAt(event.clientX));
      return;
    }
    if (hold.current?.active) setScrub(dayAt(event.clientX));
    else if (hold.current && Math.abs(event.clientX - hold.current.x) > 10) window.clearTimeout(hold.current.timer);
    if (hold.current) hold.current.x = event.clientX;
  }
  function end() {
    if (hold.current) window.clearTimeout(hold.current.timer);
    hold.current = null;
    setScrub(null);
  }
  function onKeyDown(event: React.KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
    if (step !== undefined) setKeyDay(Math.min(Math.max(readoutDay + step, 1), pace.dayCount));
    else if (event.key === "Home") setKeyDay(1);
    else if (event.key === "End") setKeyDay(pace.dayCount);
    else if (event.key === "Escape") setKeyDay(null);
    else return;
    end();
    event.preventDefault();
  }

  const points = (values: number[], from: number, to: number) => {
    const out: string[] = [];
    for (let day = from; day <= to; day++) out.push(`${day === 0 ? 0 : x(day)},${y(day === 0 ? 0 : values[day - 1]!)}`);
    return out;
  };
  const line = (values: number[], from: number, to: number) => `M${points(values, from, to).join(" L")}`;
  const area = (values: number[], to: number) =>
    to > 0 ? `${line(values, 0, to)} L${x(to)},${y(0)} Z` : "";

  const monthLabel = monthName(pace.month, pace.showsYear);
  const previousLabel = monthName(pace.previousMonth);
  const headline = sentenceCase(
    pace.headline.kind === "versus" ? t("stats.pace.versus", monthLabel, previousLabel) : t("stats.pace.alone", monthLabel),
  );
  const readoutDate = (() => {
    const date = dayAndMonth(pace.month, readoutDay);
    return pace.reference.kind === "today" && pace.reference.day === readoutDay ? t("stats.pace.today", date) : date;
  })();
  const showsDate = isToday || lineDay !== null;
  // The date fades out as it was, rather than turning back to today's first.
  const shownDate = useRef(readoutDate);
  if (showsDate) shownDate.current = readoutDate;
  const series = [
    { name: monthLabel, values: pace.focus.values },
    ...(alone ? [] : [{ name: previousLabel, values: pace.previous.values }]),
  ];
  const valueText = [readoutDate, ...series.map((s) => `${s.name} ${money(s.values[readoutDay - 1]!, currency)}`)].join(", ");
  const rows = useMemo(
    () =>
      Array.from({ length: pace.dayCount }, (_, i) => [
        String(i + 1),
        ...series.map((s) => money(s.values[i]!, currency)),
      ]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pace, currency, alone],
  );

  // Reserve the longest labels so the plot stays under the finger while scrubbing.
  const fullDate = dayAndMonth(pace.month, pace.dayCount);
  const widest = (index: number) => rows.reduce((best, row) => row[index]!.length > best.length ? row[index]! : best, "");

  return (
    <section data-testid="stats-pace">
      <SectionHeader title={t("stats.pace.title")} sentence={headline} sentenceKey={headline} />
      <div className={cn(HEADER_TO_BODY, "mb-3 flex min-h-[1.35em] flex-wrap items-center gap-x-2 gap-y-1 text-footnote text-text-2 tabular-nums")} aria-hidden>
        <span className={cn(RESERVED, "me-auto", fadeHidden(!showsDate))} data-reserve={isToday ? t("stats.pace.today", fullDate) : fullDate}>
          <span>{shownDate.current}</span>
        </span>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {series.map((line, index) => (
            <span key={index} className="flex max-w-full items-center gap-1.5">
              <Swatch focus={index === 0} />
              <span>{shortMonthName(index === 0 ? pace.month : pace.previousMonth)}</span>
              <strong className={cn(RESERVED, "text-start font-semibold text-text")} data-reserve={widest(index + 1)}>
                <span>{money(line.values[readoutDay - 1]!, currency)}</span>
              </strong>
            </span>
          ))}
        </div>
      </div>
      <div ref={frame} dir="ltr" className="relative">
        <div
          role="slider"
          tabIndex={0}
          aria-label={t("stats.pace.title")}
          aria-orientation="horizontal"
          aria-valuemin={1}
          aria-valuemax={pace.dayCount}
          aria-valuenow={readoutDay}
          aria-valuetext={valueText}
          aria-description={t("web.stats.pace.hint")}
          onKeyDown={onKeyDown}
          onBlur={() => setKeyDay(null)}
          className="rounded-sm outline-offset-4 focus-visible:outline-2 focus-visible:outline-focus"
        >
          <svg
            ref={plot}
            width={width}
            height={HEIGHT}
            viewBox={`0 0 ${width} ${HEIGHT}`}
            aria-hidden
            className="block touch-pan-y select-none"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={end}
            onPointerCancel={end}
            onPointerLeave={end}
          >
            <defs>
              <linearGradient id={`${clipId}-fill`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" className="[stop-color:var(--tx-brand)]" stopOpacity="0.34" />
                <stop offset="1" className="[stop-color:var(--tx-brand)]" stopOpacity="0" />
              </linearGradient>
              <clipPath id={`${clipId}-reveal`}>
                <rect x="0" y="0" width={width * reveal} height={HEIGHT} />
              </clipPath>
            </defs>
            <line x1={GUTTER} x2={width} y1={TOP} y2={TOP} className="stroke-separator" strokeDasharray="2 4" />
            <line x1="0" x2={width} y1={HEIGHT - 0.5} y2={HEIGHT - 0.5} className="stroke-separator" />
            <g clipPath={`url(#${clipId}-reveal)`}>
              <Line series={pace.previous} values={previousValues} hidden={alone} line={line} area={area} gradient={`${clipId}-fill`} />
              <Line series={pace.focus} values={focusValues} hidden={false} line={line} area={area} gradient={`${clipId}-fill`} />
            </g>
            {width > 0 && (
              <g aria-hidden className={MARK_FADE} style={{ opacity: isToday ? 1 : 0 }}>
                <line x1={x(pace.reference.day)} x2={x(pace.reference.day)} y1={TOP} y2={HEIGHT} className="stroke-text" opacity="0.45" />
                <circle cx={x(pace.reference.day)} cy={y(focusValues[pace.reference.day - 1] ?? 0)} r="5.5" className="fill-brand stroke-background" strokeWidth="2.5" />
              </g>
            )}
            <line
              x1={x(lastLineDay.current)}
              x2={x(lastLineDay.current)}
              y1={TOP}
              y2={HEIGHT}
              className="stroke-text transition-opacity duration-100 motion-reduce:transition-none"
              style={{ opacity: lineDay !== null ? 1 : 0 }}
            />
            <ScaleLabel x={0} y={TOP} text={compact(pace.yMax)} />
          </svg>
        </div>
        <div aria-hidden className="relative mt-2 h-4 text-caption2 text-text-3 tabular-nums">
          {TICK_DAYS.map((day) => (
            <span key={day} className="absolute -translate-x-1/2" style={{ left: `${((day - 0.5) / DAY_SLOTS) * 100}%` }}>
              {day}
            </span>
          ))}
        </div>
      </div>
      <ChartTable
        caption={`${t("stats.pace.title")}: ${headline}`}
        head={[t("stats.accessibility.axisDay"), ...series.map((s) => `${s.name}, ${t("shifts.earningsSection")}`)]}
        rows={rows}
      />
    </section>
  );
}

function Swatch({ focus }: { focus: boolean }) {
  return (
    <svg aria-hidden width="12" height="2" viewBox="0 0 12 2" className={focus ? "text-brand" : "text-text-3"}>
      <line x1="0" x2="12" y1="1" y2="1" stroke="currentColor" strokeWidth="2" strokeDasharray={focus ? undefined : "3 2"} />
    </svg>
  );
}

/** One month's line: the solid part, the scheduled part at lower opacity, and a dashed grey line for the month before. */
function Line({
  series,
  values,
  hidden,
  line,
  area,
  gradient,
}: {
  series: PaceSeries;
  values: number[];
  hidden: boolean;
  line: (values: number[], from: number, to: number) => string;
  area: (values: number[], to: number) => string;
  gradient: string;
}) {
  const focus = series.role === "focus";
  const transition = "transition-opacity duration-300 motion-reduce:transition-none";
  if (!focus) {
    return <path d={line(values, 0, series.dayCount)} fill="none" strokeWidth="1.5" strokeDasharray="5 5" className={cn("stroke-text-3", transition)} opacity={hidden ? 0 : 1} />;
  }
  return (
    <g>
      <path d={area(values, series.solidThrough)} fill={`url(#${gradient})`} />
      <path d={line(values, 0, series.solidThrough)} fill="none" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="stroke-brand" />
      {series.solidThrough < series.dayCount && (
        <path d={line(values, series.solidThrough, series.dayCount)} fill="none" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="stroke-brand" opacity="0.35" />
      )}
    </g>
  );
}
