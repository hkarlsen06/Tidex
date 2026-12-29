import { api } from "@convex/_generated/api";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, CircleCheck, TriangleAlert } from "lucide-react";
import { type ReactNode, useState } from "react";
import { cn } from "@/ui/cn";
import { ListRow, RowChevron } from "@/ui/List";
import { SegmentedControl } from "@/ui/SegmentedControl";
import { Skeleton } from "@/ui/Skeleton";
import { Swap } from "@/ui/Swap";
import { useMediaQuery } from "@/ui/useMediaQuery";
import { type AdminStatDetail, type AdminStatsPage, adminError, localTimeZone, number, useRead } from "./api";
import { BarChart, Spark, TrackFill } from "./charts";
import { BackButton, ErrorNote, Pane, Present, RefreshButton, UserBadges, UserLabel } from "./components";

const PERIODS = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "84", label: "12 weeks" },
] as const;
type Period = (typeof PERIODS)[number]["value"];
type Days = 7 | 30 | 84;

/** The open stat and the period, both in the address, so Back and a reload keep them. 30 days is the default and stays out. */
export type StatsSearch = { stat?: string; days?: 7 | 84 };
export const statsSearch = (search: Record<string, unknown>): StatsSearch => ({
  stat: typeof search.stat === "string" ? search.stat : undefined,
  days: search.days === 7 || search.days === 84 ? search.days : undefined,
});

type Section = AdminStatsPage["sections"][number];
type Item = Section["items"][number];
type Of<K extends Item["kind"]> = Extract<Item, { kind: K }>;
type Bar = Of<"bars">["bars"][number];
type Open = (key: string) => void;

/**
 * AdminStatsView: the server picks the sections and what each item is, and this draws them. Every
 * number opens its detail, which says how it is counted and lists the people in it.
 */
export function Stats() {
  const { stat, days: picked } = useSearch({ from: "/_app/settings/admin/stats" });
  const days: Days = picked ?? 30;
  const navigate = useNavigate();
  const go = (search: StatsSearch, replace = false) => void navigate({ to: "/settings/admin/stats", search, replace });
  const [refresh, setRefresh] = useState(0);
  // A refresh or a new period keeps the last page up until its own numbers arrive.
  const page = useRead(api.adminStats.overview, { days, time_zone: localTimeZone() }, refresh, "action");
  const wide = useMediaQuery("(min-width: 64rem)");

  if (stat !== undefined) {
    // One answer to a question, such as iPhone 16, is a level below the question.
    const parent = /^(answer-[a-z]+)-/.exec(stat)?.[1];
    return (
      <Pane id={stat} depth={parent === undefined ? 1 : 2}>
        <StatDetail key={`${stat} ${days}`} stat={stat} days={days} onOpen={(next) => go({ stat: next, days: picked })} onBack={() => go({ stat: parent, days: picked })} backLabel={parent === undefined ? "Stats" : "All answers"} />
      </Pane>
    );
  }

  const open: Open = (next) => go({ stat: next, days: picked });
  const sections = page.latest?.sections ?? [];
  // The headline and the problems run the full width; the rest flows in two columns on a wide screen.
  const top = sections.slice(0, 2);
  const rest = sections.slice(2);
  const columns = wide ? [rest.filter((_, i) => i % 2 === 0), rest.filter((_, i) => i % 2 === 1)] : [rest];
  const updated = page.latest ? `Updated ${new Date(page.latest.generatedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : null;
  return (
    <Pane id="" depth={0}>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <SegmentedControl<Period>
          aria-label="Period"
          className="sm:max-w-sm"
          value={String(days) as Period}
          onValueChange={(next) => go({ days: next === "30" ? undefined : (Number(next) as 7 | 84) }, true)}
          options={PERIODS}
        />
        <span className="ms-auto">
          <RefreshButton updated={updated} loading={page.loading} onClick={() => setRefresh((n) => n + 1)} />
        </span>
      </div>
      <ErrorNote message={page.error !== undefined ? adminError(page.error) : null} className="pb-4" />
      <Swap id={sections.length === 0 ? "empty" : "stats"}>
        <Present>
          {sections.length === 0 ? (
            page.loading && <StatsSkeleton />
          ) : (
            // The dimming waits a moment, so a quick answer swaps the numbers without a flicker.
            <div aria-busy={page.loading || undefined} className={cn("transition-opacity duration-200", page.loading && "opacity-60 delay-300")}>
              {top.map((section) => (
                <StatsSection key={section.title} section={section} onOpen={open} />
              ))}
              <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-6 lg:grid-cols-2">
                {columns.map((column, c) => (
                  <div key={c} className="min-w-0">
                    {column.map((section) => (
                      <StatsSection key={section.title} section={section} onOpen={open} />
                    ))}
                  </div>
                ))}
              </div>
              <p className="px-4 text-footnote text-text-3">Your own account is not counted anywhere on this page.</p>
            </div>
          )}
        </Present>
      </Swap>
    </Pane>
  );
}

function StatsSkeleton() {
  return (
    <div role="status" aria-label="Loading">
      <div aria-hidden>
        <Skeleton className="ms-4 mb-3 h-10 w-56" />
        <div className="mb-8 grid grid-cols-2 gap-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32 rounded-lg" />
          ))}
        </div>
        <Skeleton className="ms-4 mb-3 h-10 w-56" />
        <Skeleton className="h-64 rounded-lg" />
      </div>
    </div>
  );
}

const card = "overflow-hidden rounded-lg bg-surface shadow-subtle";

function StatsSection({ section, onOpen }: { section: Section; onOpen: Open }) {
  return (
    <section className="mb-8 min-w-0" aria-label={section.title}>
      <SectionHeading title={section.title} base={section.base} />
      <div className="space-y-2">
        {section.items.map((item, i) => (
          <ItemView key={i} item={item} onOpen={onOpen} />
        ))}
      </div>
    </section>
  );
}

/** What the group is about, and under it who and when it counts. */
function SectionHeading({ title, base }: { title: string; base?: string }) {
  return (
    <div className="mb-3 px-4">
      <h2 className="text-title3 font-semibold text-balance text-text">{title}</h2>
      {base && <p className="mt-0.5 text-footnote text-text-2">{base}</p>}
    </div>
  );
}

function ItemView({ item, onOpen }: { item: Item; onOpen: Open }) {
  switch (item.kind) {
    case "metrics":
      return (
        <div className={cn("grid gap-2", item.metrics.length === 3 ? "grid-cols-3" : "grid-cols-2 lg:grid-cols-4")}>
          {item.metrics.map((metric) => (
            <MetricTile key={metric.key} metric={metric} onOpen={onOpen} />
          ))}
        </div>
      );
    case "alerts":
      return (
        <div className={cn("grouped-separators", card)}>
          {item.alerts.length === 0 ? (
            <ListRow title="Nothing to look at" icon={CircleCheck} iconClassName="text-success" />
          ) : (
            item.alerts.map((alert) => (
              <ListRow key={alert.key} title={alert.title} subtitle={alert.detail} icon={TriangleAlert} iconClassName="text-warning" value={<span className="font-semibold text-text">{alert.value}</span>} chevron onClick={() => onOpen(alert.key)} />
            ))
          )}
        </div>
      );
    case "bars":
      return <Bars title={item.title} bars={item.bars} onOpen={onOpen} />;
    case "columns":
      return <Columns item={item} onOpen={onOpen} />;
    case "answers":
      return (
        <div className={cn("grouped-separators", card)}>
          {item.answers.map((answer) => (
            <ListRow
              key={answer.key}
              title={answer.label}
              value={
                <>
                  <span className="text-text">{answer.value}</span> {answer.share}
                </>
              }
              chevron
              onClick={() => onOpen(answer.key)}
            />
          ))}
        </div>
      );
    default:
      return null;
  }
}

function MetricTile({ metric, onOpen }: { metric: Of<"metrics">["metrics"][number]; onOpen: Open }) {
  const { change } = metric;
  const Arrow = change?.direction === "up" ? ArrowUp : change?.direction === "down" ? ArrowDown : null;
  return (
    <button type="button" onClick={() => onOpen(metric.key)} className={cn(card, "pressable flex min-w-0 flex-col p-3 text-start wrap-anywhere hover:bg-surface-2/60 active:bg-surface-2")}>
      <span className="text-caption font-medium text-text-2">{metric.label}</span>
      <span className="mt-0.5 text-title2 font-semibold text-text tabular-nums">{metric.value}</span>
      {change && (
        <span className="flex items-center gap-0.5 text-caption text-text-2 tabular-nums">
          {Arrow && <Arrow className={cn("size-3 shrink-0", change.direction === "up" ? "text-success" : "text-warning")} aria-label={change.direction === "up" ? "Up" : "Down"} />}
          {change.text}
        </span>
      )}
      {metric.trend && (
        <span className="mt-auto block pt-3">
          <Spark values={metric.trend} />
        </span>
      )}
    </button>
  );
}

const ItemTitle = ({ children, note }: { children: ReactNode; note?: string | null }) => (
  <div className="px-4 pt-3 pb-1">
    <h3 className="text-footnote font-semibold text-text">{children}</h3>
    {note && <p className="text-footnote text-text-2">{note}</p>}
  </div>
);

/** One row per bar: the label and its number over a track. A row with a key opens what it counts. */
function Bars({ title, bars, onOpen }: { title: string | null; bars: Bar[]; onOpen: Open }) {
  return (
    <div className={card}>
      {title && <ItemTitle>{title}</ItemTitle>}
      <ul className="py-1.5">
        {bars.map((bar) => {
          const body = (
            <>
              <span className="min-w-0 flex-1">
                <span className="mb-1.5 flex items-baseline gap-2 text-subheadline">
                  <span className="min-w-0 flex-1 wrap-anywhere text-text">{bar.label}</span>
                  <span className="shrink-0 text-text-2 tabular-nums">{bar.text}</span>
                </span>
                <span className="block h-1.5 overflow-hidden rounded-full bg-surface-2">
                  <TrackFill share={bar.share} className="bg-brand" />
                </span>
              </span>
              {bar.key !== null && <RowChevron />}
            </>
          );
          const row = "flex w-full items-center gap-3 px-4 py-2 text-start";
          return (
            <li key={bar.label}>
              {bar.key === null ? (
                <div className={row}>{body}</div>
              ) : (
                <button type="button" onClick={() => onOpen(bar.key!)} className={cn(row, "row-interactive min-h-12 focus-visible:-outline-offset-2")}>
                  {body}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A few labelled columns, each one a button. */
function Columns({ item, onOpen }: { item: Of<"columns">; onOpen: Open }) {
  const top = Math.max(...item.columns.map((c) => c.value), 1);
  return (
    <div className={card}>
      <ItemTitle note={item.note}>{item.title}</ItemTitle>
      <ul className="flex px-2 pb-2">
        {item.columns.map((column) => (
          <li key={column.label} className="min-w-0 flex-1">
            <button
              type="button"
              disabled={column.key === null}
              onClick={() => column.key !== null && onOpen(column.key)}
              className="row-interactive flex w-full flex-col items-center rounded-sm px-0.5 py-2 focus-visible:-outline-offset-2"
            >
              <span className="mb-1 text-caption font-medium text-text tabular-nums">{column.text}</span>
              <span className="flex h-24 w-full max-w-9 items-end border-b border-separator" aria-hidden>
                <span className="block w-full rounded-t-xxs bg-brand" style={{ height: `${(100 * column.value) / top}%` }} />
              </span>
              <span className="mt-1.5 text-caption2 whitespace-nowrap text-text-2 tabular-nums">{column.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What a number counts, how it moved, and who is in it. */
function StatDetail({ stat, days, onOpen, onBack, backLabel }: { stat: string; days: Days; onOpen: Open; onBack: () => void; backLabel: string }) {
  const { data, error, loading } = useRead(api.adminStats.detail, { key: stat, days, time_zone: localTimeZone() }, 0, "action");
  return (
    <div>
      <BackButton onClick={onBack}>{backLabel}</BackButton>
      <ErrorNote message={error !== undefined ? adminError(error) : null} className="pb-4" />
      <Swap id={data ? "detail" : "loading"}>
        <Present>{data ? <DetailBody detail={data} days={days} onOpen={onOpen} /> : loading && <DetailSkeleton />}</Present>
      </Swap>
    </div>
  );
}

function DetailBody({ detail, days, onOpen }: { detail: AdminStatDetail; days: Days; onOpen: Open }) {
  const { chart } = detail;
  const people = detail.people.length > 0;
  return (
    <div className={cn("grid grid-cols-[minmax(0,1fr)] items-start gap-x-6", people && "lg:grid-cols-2")}>
      <div className="min-w-0">
        <header className="mb-6 px-4">
          <h2 className="text-title3 font-semibold text-balance text-text">{detail.title}</h2>
          <p className="mt-1 text-large-title font-bold tracking-tight wrap-anywhere text-text tabular-nums">{detail.value}</p>
          <p className="mt-1 text-subheadline text-text">{detail.base}</p>
          {detail.explanation && <p className="mt-2 text-footnote text-text-2">{detail.explanation}</p>}
        </header>
        <div className="mb-8 space-y-2">
          {chart && (
            <div className={cn(card, "p-4")}>
              <h3 className="mb-3 text-footnote font-semibold text-text">{chart.title}</h3>
              <BarChart label={chart.title} height={140} every={Math.max(Math.ceil(chart.points.length / 6), 1)} points={chart.points} />
            </div>
          )}
          {detail.bars.map((group) => (
            <Bars key={group.title} title={group.title} bars={group.bars} onOpen={onOpen} />
          ))}
        </div>
      </div>
      {people && (
        <div className="min-w-0">
          {detail.people.map((group) => (
            <PeopleGroup key={group.title} group={group} stat={{ stat: detail.key, days: days === 30 ? undefined : days }} />
          ))}
        </div>
      )}
    </div>
  );
}

function PeopleGroup({ group, stat }: { group: AdminStatDetail["people"][number]; stat: StatsSearch }) {
  const navigate = useNavigate();
  return (
    <section className="mb-8" aria-label={group.title}>
      <div className="mb-3 flex items-baseline justify-between gap-3 px-4">
        <h3 className="text-body font-semibold text-text">{group.title}</h3>
        <span className="text-footnote text-text-2 tabular-nums">
          {group.total > group.people.length ? `First ${number(group.people.length)} of ` : ""}
          {number(group.total)} {group.total === 1 ? "person" : "people"}
        </span>
      </div>
      {group.people.length > 0 && (
        <ul className={cn("grouped-separators", card)}>
          {group.people.map(({ user, note }) => (
            <li key={user.id}>
              <button type="button" onClick={() => void navigate({ to: "/settings/admin/users", search: { user: user.id, ...stat } })} className="row-interactive flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-start focus-visible:-outline-offset-2">
                <span className="min-w-0 flex-1">
                  <UserLabel user={user} />
                  {note && <span className="mt-0.5 block ps-12 text-caption text-text-2 tabular-nums">{note}</span>}
                </span>
                <UserBadges user={user} />
                <RowChevron />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DetailSkeleton() {
  return (
    <div role="status" aria-label="Loading">
      <div aria-hidden>
        <Skeleton className="ms-4 mb-3 h-5 w-48" />
        <Skeleton className="ms-4 mb-3 h-9 w-24" />
        <Skeleton className="ms-4 mb-6 h-4 w-64" />
        <Skeleton className="mb-8 h-48 rounded-lg" />
        <Skeleton className="h-64 rounded-lg" />
      </div>
    </div>
  );
}
