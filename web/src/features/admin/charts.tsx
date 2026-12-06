import type { ReactNode } from "react";
import { cn } from "@/ui/cn";

type Point = { label: string; value: number };

/** Whole-number gridline values: 0, half, top. A chart of 1 or 2 users gets no 0.5 line. */
function ticks(max: number) {
  const top = Math.max(max, 1);
  return [...new Set([0, Math.floor(top / 2), top])].sort((a, b) => a - b);
}

function YAxis({ values, top }: { values: number[]; top: number }) {
  return (
    <div className="relative w-7 shrink-0 text-caption2 text-text-2" aria-hidden>
      {values.map((v) => (
        <span key={v} className="absolute end-1 -translate-y-1/2 tabular" style={{ top: `${100 - (v / top) * 100}%` }}>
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
    <div className="@container ms-7 mt-1" aria-hidden>
      <div className="relative h-[1lh] text-caption2 text-text-2">
        {shown.map(({ label, i }, k) => {
          const x = at(i);
          return (
            <span
              key={`${label}-${i}`}
              className={cn("absolute whitespace-nowrap", last > 3 && (last - k) % 2 === 1 && "@max-sm:hidden")}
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
    <div role="img" aria-label={label}>
      <div className="flex" style={{ height }}>
        <YAxis values={values} top={top} />
        <div className="relative flex min-w-0 flex-1 items-end gap-px">
          <Gridlines values={values} top={top} />
          {points.map((p, i) => (
            <div key={`${p.label}-${i}`} className="relative flex h-full min-w-0 flex-1 items-end" title={`${p.label}: ${p.value}`}>
              <div className={cn("w-full rounded-t-xxs", color)} style={{ height: `${(p.value / top) * 100}%` }} />
            </div>
          ))}
        </div>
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
  const x = (i: number) => (points.length <= 1 ? 0 : (i / (points.length - 1)) * 100);
  const y = (v: number) => 100 - (v / top) * 100;
  const line = points.map((p, i) => `${x(i)},${y(p.value)}`).join(" ");
  return (
    <div role="img" aria-label={label}>
      <div className="flex" style={{ height: 110 }}>
        <YAxis values={values} top={top} />
        <div className="relative min-w-0 flex-1">
          <Gridlines values={values} top={top} />
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
            <polygon points={`0,100 ${line} 100,100`} className="fill-purple/20" />
            <polyline points={line} fill="none" className="stroke-purple" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          </svg>
        </div>
      </div>
      <XLabels points={points} every={every} at={x} />
    </div>
  );
}

/** A progress ring for tiles whose value is a share. */
export function Ring({ progress, size = 36 }: { progress: number; size?: number }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  const share = Math.min(Math.max(progress, 0), 1);
  return (
    <svg viewBox="0 0 36 36" width={size} height={size} role="img" aria-label={`${Math.round(share * 100)}%`} className="shrink-0 -rotate-90">
      <circle cx="18" cy="18" r={r} fill="none" strokeWidth="4" className="stroke-surface-2" />
      {share > 0 && <circle cx="18" cy="18" r={r} fill="none" strokeWidth="4" strokeLinecap="round" className="stroke-brand" strokeDasharray={`${share * c} ${c}`} />}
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
    <div className="flex items-center gap-5">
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
                className={SLICES[i % SLICES.length]}
                strokeDasharray={`${length} ${100 - length}`}
                strokeDashoffset={-offset}
              />
            );
            offset += length;
            return slice;
          })}
      </svg>}
      <ul className="min-w-0 flex-1 space-y-1.5 text-subheadline">
        {rows.map((row, i) => (
          <li key={row.label} className="flex items-center gap-2">
            {ring && <span className={cn("size-2.5 shrink-0 rounded-full", DOTS[i % DOTS.length])} aria-hidden />}
            <span className="min-w-0 flex-1 truncate text-text">{row.label}</span>
            <span className="tabular text-text-2">{row.value.toLocaleString("en")}</span>
            <span className="w-10 text-end text-footnote tabular text-text-3">{percent(row.value, sum)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** "43%", or a dash when there is nothing to divide by. */
export const percent = (value: number, whole: number) => (whole > 0 ? `${Math.round((value / whole) * 100)}%` : "–");

/** Horizontal bars, each a share of `whole`. */
export function HBars({ rows, whole, tone = "bg-brand" }: { rows: Point[]; whole: number; tone?: string }) {
  return (
    <ul className="space-y-2.5">
      {rows.map((row) => (
        <li key={row.label}>
          <div className="mb-1 flex items-baseline gap-2 text-subheadline">
            <span className="min-w-0 flex-1 truncate text-text">{row.label}</span>
            <span className="tabular text-text">{row.value.toLocaleString("en")}</span>
            <span className="w-10 text-end text-footnote tabular text-text-3">{percent(row.value, whole)}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-surface-2">
            <div className={cn("h-full rounded-full", tone)} style={{ width: `${whole > 0 ? Math.min((row.value / whole) * 100, 100) : 0}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
