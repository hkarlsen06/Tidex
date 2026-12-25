import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/ui/cn";

type Point = { label: string; value: number };

/*
 * Bars draw at full size and slide into their track by `translate`, which the GPU animates: they grow
 * from the baseline when they first show, and glide to a new value after a refresh. Reduced motion
 * makes both instant through the global rule in app.css.
 */
const grow = "[transition:translate_var(--spring-size)]";

/** Whole-number gridline values: 0, half, top. A chart of 1 or 2 users gets no 0.5 line. */
function ticks(max: number) {
  const top = Math.max(max, 1);
  return [...new Set([0, Math.floor(top / 2), top])].sort((a, b) => a - b);
}

function YAxis({ values, top }: { values: number[]; top: number }) {
  return (
    <div className="relative min-w-7 pe-1 text-caption2 text-text-2 tabular-nums" aria-hidden>
      <span className="invisible">{top}</span>
      {values.map((v) => (
        <span key={v} className="absolute end-1 -translate-y-1/2 animate-fade-in tabular-nums" style={{ top: `${100 - (v / top) * 100}%` }}>
          {v}
        </span>
      ))}
    </div>
  );
}

function Gridlines({ values, top }: { values: number[]; top: number }) {
  return (
    <>
      {values.map((v) => (
        <div key={v} className="absolute inset-x-0 border-t border-separator" style={{ top: `${100 - (v / top) * 100}%` }} aria-hidden />
      ))}
    </>
  );
}

/**
 * Labels for every `every`-th point. Each sits under its point and slides from start-aligned at the
 * left end to end-aligned at the right, so none spills past the chart. Under 24rem, with more than
 * four labels, every other one hides, counted back from the latest.
 */
function XLabels({ points, every, at }: { points: Point[]; every: number; at: (i: number) => number }) {
  const shown = points.map((p, i) => ({ label: p.label, i })).filter(({ i }) => i % every === 0);
  const last = shown.length - 1;
  return (
    <div className="@container col-start-2 mt-1" aria-hidden>
      <div className="relative h-[1lh] text-caption2 text-text-2">
        {shown.map(({ label, i }, k) => {
          const x = at(i);
          return (
            <span
              key={`${label}-${i}`}
              className={cn("absolute animate-fade-in whitespace-nowrap", last > 3 && (last - k) % 2 === 1 && "@max-sm:hidden")}
              style={{ left: `${x}%`, translate: `${-x}% 0` }}
            >
              {label}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** Bars per bucket, drawn in HTML so the chart fills any width. */
export function BarChart({ points, every = 6, color = "bg-brand", height = 110, label }: { points: Point[]; every?: number; color?: string; height?: number; label: string }) {
  const max = Math.max(...points.map((p) => p.value), 0);
  const values = ticks(max);
  const top = values[values.length - 1];
  return (
    <div role="img" aria-label={label} className="grid grid-cols-[auto_minmax(0,1fr)]">
      <YAxis values={values} top={top} />
      <div className="relative flex items-end gap-px" style={{ height }}>
        <Gridlines values={values} top={top} />
        {points.map((p, i) => (
          <div key={`${p.label}-${i}`} className="relative h-full min-w-0 flex-1 overflow-hidden" title={`${p.label}: ${p.value}`}>
            <BarFill share={p.value / top} className={color} />
          </div>
        ))}
      </div>
      <XLabels points={points} every={every} at={(i) => ((i + 0.5) / points.length) * 100} />
    </div>
  );
}

/** A line over a soft area, for the last 30 days. */
export function AreaChart({ points, every = 10, label }: { points: Point[]; every?: number; label: string }) {
  const max = Math.max(...points.map((p) => p.value), 0);
  const values = ticks(max);
  const top = values[values.length - 1];
  const x = (i: number) => (points.length <= 1 ? 50 : (i / (points.length - 1)) * 100);
  const y = (v: number) => 100 - (v / top) * 100;
  // A single day draws as a level line across the chart rather than a point at its edge.
  const line = points.length === 1 ? `0,${y(points[0].value)} 100,${y(points[0].value)}` : points.map((p, i) => `${x(i)},${y(p.value)}`).join(" ");
  return (
    <div role="img" aria-label={label} className="grid grid-cols-[auto_minmax(0,1fr)]">
      <YAxis values={values} top={top} />
      <div className="relative h-[110px]">
        <Gridlines values={values} top={top} />
        {/* It wipes in from the start when it first shows. */}
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 size-full overflow-visible [clip-path:inset(-4px)] [transition:clip-path_var(--spring-page)] starting:[clip-path:inset(-4px_100%_-4px_-4px)] rtl:starting:[clip-path:inset(-4px_-4px_-4px_100%)]"
        >
          <polygon points={`0,100 ${line} 100,100`} className="fill-purple/20" />
          <polyline points={line} fill="none" className="stroke-purple" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        </svg>
      </div>
      <XLabels points={points} every={every} at={x} />
    </div>
  );
}

/** A progress ring for tiles whose value is a share. */
export function Ring({ progress, size = 36 }: { progress: number; size?: number }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  const share = clamp(progress);
  return (
    <svg viewBox="0 0 36 36" width={size} height={size} role="img" aria-label={`${Math.round(share * 100)}%`} className="shrink-0 -rotate-90">
      <circle cx="18" cy="18" r={r} fill="none" strokeWidth="4" className="stroke-surface-2" />
      {share > 0 && (
        <circle
          cx="18"
          cy="18"
          r={r}
          fill="none"
          strokeWidth="4"
          strokeLinecap="round"
          className="stroke-brand [stroke-dasharray:var(--dash)] [transition:stroke-dasharray_var(--spring-size)] starting:[stroke-dasharray:0_100]"
          style={{ "--dash": `${share * c} ${c}` } as CSSProperties}
        />
      )}
    </svg>
  );
}

const SLICES = ["stroke-brand", "stroke-purple", "stroke-success", "stroke-warning"];
const DOTS = ["bg-brand", "bg-purple", "bg-success", "bg-warning"];

/** A few options that add up to the whole. A single option gets its row only, because its ring would be one solid circle. */
export function Donut({ rows, title }: { rows: Point[]; title?: ReactNode }) {
  const sum = rows.reduce((total, r) => total + r.value, 0);
  const ring = rows.length > 1;
  const r = 15.9155;
  let offset = 0;
  return (
    <div className="flex flex-wrap items-center justify-center gap-4">
      {ring && <svg viewBox="0 0 40 40" className="size-28 shrink-0 -rotate-90" role="img" aria-label={typeof title === "string" ? title : undefined}>
        <circle cx="20" cy="20" r={r} fill="none" strokeWidth="6" className="stroke-surface-2" />
        {sum > 0 &&
          rows.map((row, i) => {
            const length = (row.value / sum) * 100;
            const slice = (
              <circle
                key={row.label}
                cx="20"
                cy="20"
                r={r}
                fill="none"
                strokeWidth="6"
                className={cn(
                  SLICES[i % SLICES.length],
                  "[stroke-dasharray:var(--dash)] [stroke-dashoffset:var(--offset)] [transition:stroke-dasharray_var(--spring-size),stroke-dashoffset_var(--spring-size)] starting:[stroke-dasharray:0_100]",
                )}
                style={{ "--dash": `${length} ${100 - length}`, "--offset": -offset } as CSSProperties}
              />
            );
            offset += length;
            return slice;
          })}
      </svg>}
      <ul className="min-w-0 grow basis-52 space-y-2 text-subheadline">
        {rows.map((row, i) => (
          <li key={row.label} className="flex items-center gap-2">
            {ring && <span className={cn("size-2.5 shrink-0 rounded-full", DOTS[i % DOTS.length])} aria-hidden />}
            <span className="min-w-0 flex-1 wrap-anywhere text-text">{row.label}</span>
            <span className="shrink-0 tabular-nums text-text-2">{row.value.toLocaleString("en")}</span>
            <span className="w-10 shrink-0 text-end text-footnote tabular-nums text-text-3">{percent(row.value, sum)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** "43%", or a dash when there is nothing to divide by. */
export const percent = (value: number, whole: number) => (whole > 0 ? `${Math.round((value / whole) * 100)}%` : "–");

/** A vertical bar inside a clipping column: full height, lowered by the share it doesn't reach. */
export function BarFill({ share, className }: { share: number; className?: string }) {
  return (
    <div
      className={cn("h-full w-full rounded-t-xxs [translate:0_calc(var(--hidden)*1%)] starting:[translate:0_100%]", grow, className)}
      style={{ "--hidden": (1 - clamp(share)) * 100 } as CSSProperties}
    />
  );
}

const clamp = (share: number) => Math.min(Math.max(share, 0), 1);

/**
 * A horizontal bar's fill inside a rounded, clipping track: the full-width fill slides in from the
 * start, so its leading end keeps its round cap at every length.
 */
export function TrackFill({ share, className }: { share: number; className?: string }) {
  const hidden = (1 - clamp(share)) * 100;
  return (
    // A span, so it can sit inside a button's card.
    <span
      className={cn("block h-full w-full rounded-full [translate:calc(var(--hidden)*-1%)_0] starting:[translate:-100%_0] rtl:[translate:calc(var(--hidden)*1%)_0] rtl:starting:[translate:100%_0]", grow, className)}
      style={{ "--hidden": hidden } as CSSProperties}
    />
  );
}

/** Horizontal bars, each a share of `whole`. */
export function HBars({ rows, whole, tone = "bg-brand" }: { rows: Point[]; whole: number; tone?: string }) {
  return (
    <ul className="space-y-2.5">
      {rows.map((row) => (
        <li key={row.label}>
          <div className="mb-1 flex items-baseline gap-2 text-subheadline">
            <span className="min-w-0 flex-1 wrap-anywhere text-text">{row.label}</span>
            <span className="shrink-0 tabular-nums text-text">{row.value.toLocaleString("en")}</span>
            <span className="w-10 shrink-0 text-end text-footnote tabular-nums text-text-3">{percent(row.value, whole)}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-surface-2">
            <TrackFill share={whole > 0 ? row.value / whole : 0} className={tone} />
          </div>
        </li>
      ))}
    </ul>
  );
}
