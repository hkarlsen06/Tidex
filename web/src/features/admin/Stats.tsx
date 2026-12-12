import { api } from "@convex/_generated/api";
import { type ReactNode, useState } from "react";
import { cn } from "@/ui/cn";
import { Skeleton } from "@/ui/Skeleton";
import { Swap } from "@/ui/Swap";
import { useMediaQuery } from "@/ui/useMediaQuery";
import { adminError, localTimeZone, useRead } from "./api";
import { BarChart, BarFill, Donut, HBars, percent, Ring } from "./charts";
import { Disclosure, ErrorNote, GroupHeader, Present, RefreshButton, StatTile, TileRow } from "./components";

type Tile = { label: string; value: string; caption?: string | null; progress?: number | null };
type Row = { label: string; value: number };
type ListRow = { label: string; value: string; detail?: string | null };
type Cohort = { label: string; total: number; logged: number; active: number };
type Item = {
  kind: string;
  title?: string | null;
  collapsed?: boolean;
  tiles?: Tile[];
  points?: { date: string; value: number }[];
  rows?: Row[] & ListRow[] & Cohort[];
  total?: number | null;
};
type Section = { title: string; items: Item[] };

const monthFormat = new Intl.DateTimeFormat("en-GB", { month: "short" });
const weekFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

/** AdminStatsView: the server picks the sections and items; each item is drawn by its kind. */
export function Stats() {
  const [refresh, setRefresh] = useState(0);
  // A refresh keeps the stats on screen while the button turns, rather than blanking the page.
  const { latest: data, error, loading } = useRead(api.admin.stats, { time_zone: localTimeZone() }, refresh);
  const wide = useMediaQuery("(min-width: 64rem)");
  const sections = (data?.sections ?? []) as unknown as Section[];
  const updated = data ? `Updated ${new Date(data.generatedAt as string).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : null;
  const action = <RefreshButton updated={updated} loading={loading} onClick={() => setRefresh((n) => n + 1)} />;
  const columns = wide ? twoColumns(sections) : [sections];
  return (
    <>
      <ErrorNote message={error !== undefined ? adminError(error) : null} className="pb-4" />
      <Swap id={sections.length === 0 ? "empty" : "stats"}>
        <Present>
          {sections.length === 0 ? (
            <>
              <div className="mb-1.5 flex items-center justify-between gap-3 px-4">
                {loading ? <Skeleton className="h-3 w-28" /> : <span />}
                {action}
              </div>
              {loading && <StatsSkeleton />}
            </>
          ) : (
            <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-6 lg:grid-cols-2">
              {columns.map((column, c) => (
                <div key={c} className="min-w-0">
                  {column.map((section) => (
                    <StatsSection key={section.title} section={section} action={section === sections[0] ? action : undefined} />
                  ))}
                </div>
              ))}
            </div>
          )}
        </Present>
      </Swap>
    </>
  );
}

/** Placeholders shaped like the first sections: a row of tiles over a chart, in one column or two. */
function StatsSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-6 lg:grid-cols-2">
      {[0, 1].map((c) => (
        <div key={c} aria-hidden className={cn("min-w-0", c === 1 && "max-lg:hidden")}>
          {c === 1 && <Skeleton className="ms-4 mb-3 h-3 w-28" />}
          <TileRow count={c === 0 ? 4 : 3} className="mb-2">
            {Array.from({ length: c === 0 ? 4 : 3 }, (_, i) => (
              <Skeleton key={i} className="h-[68px] rounded-lg" />
            ))}
          </TileRow>
          <Skeleton className="mb-6 h-52 rounded-lg" />
        </div>
      ))}
    </div>
  );
}

/**
 * Splits the sections into two columns that each flow on their own, so a tall section leaves no
 * hole beside it. Each section goes to the shorter column so far, by a rough height in pixels.
 */
function twoColumns(sections: Section[]): [Section[], Section[]] {
  const columns: [Section[], Section[]] = [[], []];
  const heights = [0, 0];
  for (const section of sections) {
    const c = heights[0] <= heights[1] ? 0 : 1;
    columns[c].push(section);
    heights[c] += 50 + section.items.reduce((sum, item) => sum + itemHeight(item), 0);
  }
  return columns;
}

function itemHeight(item: Item): number {
  const rows = item.rows?.length ?? 0;
  if (item.collapsed) return 48;
  switch (item.kind) {
    case "tiles":
      return Math.ceil((item.tiles?.length ?? 0) / 3) * 90;
    case "series":
      return 210;
    case "cohorts":
      return 250;
    case "bars":
      return item.total == null && rows > 1 && rows <= 4 ? 170 : 40 + rows * 40;
    default:
      return 40 + rows * 40;
  }
}

function StatsSection({ section, action }: { section: Section; action?: ReactNode }) {
  // Tiles that open a section sit on the page background, and the rest goes in a list below.
  const first = section.items[0];
  const leadingTiles = first?.kind === "tiles" ? first : null;
  const rest = (leadingTiles ? section.items.slice(1) : section.items).filter((item) => KINDS.has(item.kind));
  return (
    <section className="mb-6 min-w-0" aria-label={section.title}>
      <GroupHeader action={action}>{section.title}</GroupHeader>
      {leadingTiles && <Tiles tiles={leadingTiles.tiles ?? []} />}
      {rest.length > 0 && (
        <div className={cn("grouped-separators overflow-hidden rounded-lg bg-surface shadow-subtle", leadingTiles && "mt-2")}>
          {rest.map((item, i) => (
            <ItemView key={i} item={item} />
          ))}
        </div>
      )}
    </section>
  );
}

function ItemView({ item }: { item: Item }) {
  if (item.collapsed) {
    return (
      <Disclosure className="min-h-12 px-4 py-2.5 text-body text-text" summary={<span className="min-w-0 flex-1">{item.title}</span>}>
        <div className="px-4 pt-1 pb-4">
          <Content item={item} title={null} />
        </div>
      </Disclosure>
    );
  }
  return (
    <div className="p-4">
      <Content item={item} title={item.title ?? null} />
    </div>
  );
}

const KINDS = new Set(["tiles", "series", "bars", "funnel", "list", "cohorts"]);

const Title = ({ children }: { children: ReactNode }) => <h3 className="mb-2 text-footnote font-semibold text-text-2">{children}</h3>;
const Empty = () => <p className="text-footnote text-text-3">No data yet</p>;

function Content({ item, title }: { item: Item; title: string | null }) {
  switch (item.kind) {
    case "tiles":
      return <Tiles tiles={item.tiles ?? []} />;
    case "series": {
      const points = item.points ?? [];
      return (
        <div>
          {title && <Title>{title}</Title>}
          <p className="mb-2 text-body font-medium text-text tabular">{points.length ? `${points[points.length - 1].value} this week` : "–"}</p>
          <BarChart
            label={title ?? "Weekly counts"}
            height={120}
            every={Math.max(Math.ceil(points.length / 6), 1)}
            points={points.map((p) => ({ label: weekFormat.format(new Date(`${p.date}T12:00:00`)), value: p.value }))}
          />
        </div>
      );
    }
    case "bars": {
      const rows = (item.rows ?? []) as Row[];
      const total = item.total ?? null;
      return (
        <div>
          {title && <Title>{title}</Title>}
          {rows.length === 0 ? (
            <Empty />
          ) : total === null && rows.length <= 4 ? (
            rows.reduce((sum, r) => sum + r.value, 0) === 0 ? <Empty /> : <Donut rows={rows} title={title ?? undefined} />
          ) : (
            <HBars rows={rows} whole={total ?? rows.reduce((sum, r) => sum + r.value, 0)} />
          )}
        </div>
      );
    }
    case "funnel": {
      const rows = (item.rows ?? []) as Row[];
      return (
        <div>
          {title && <Title>{title}</Title>}
          {rows.length === 0 ? <Empty /> : <HBars rows={rows} whole={rows[0]?.value ?? 0} tone="bg-purple" />}
        </div>
      );
    }
    case "list":
      return (
        <div>
          {title && <Title>{title}</Title>}
          <dl className={cn("-mb-2 divide-y divide-separator", !title && "-mt-2")}>
            {((item.rows ?? []) as ListRow[]).map((row) => (
              <div key={row.label} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2 wrap-anywhere">
                <dt className="min-w-0 text-subheadline text-text">
                  {row.label}
                  {row.detail && <span className="block text-footnote text-text-3">{row.detail}</span>}
                </dt>
                <dd className="max-w-full text-end text-subheadline tabular text-text-2">{row.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      );
    case "cohorts":
      return <Cohorts title={title} cohorts={(item.rows ?? []) as Cohort[]} />;
    default:
      return null;
  }
}

/** Headline numbers. A tile whose value is a share gets a ring. */
function Tiles({ tiles }: { tiles: Tile[] }) {
  return (
    <TileRow count={tiles.length}>
      {tiles.map((tile) => (
        <StatTile
          key={tile.label}
          label={tile.label}
          value={tile.value}
          caption={tile.caption}
          accessory={typeof tile.progress === "number" ? <Ring progress={tile.progress} size={30} /> : undefined}
        />
      ))}
    </TileRow>
  );
}

/** Sign-up months: the share that logged a shift and the share active in the last 30 days. */
function Cohorts({ title, cohorts }: { title: string | null; cohorts: Cohort[] }) {
  if (cohorts.length === 0) return <div>{title && <Title>{title}</Title>}<Empty /></div>;
  const share = (n: number, total: number) => (total > 0 ? n / total : 0);
  return (
    <div>
      {title && <Title>{title}</Title>}
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-caption text-text-2">
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-brand" aria-hidden />Logged a shift</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-purple" aria-hidden />Active now</span>
      </div>
      <ol aria-label={title ?? "Cohorts"} className="flex overflow-x-auto text-center text-caption2 text-text-2">
        {cohorts.map((c) => {
          const description = `${c.label}: ${percent(c.logged, c.total)} logged, ${percent(c.active, c.total)} active`;
          return (
            <li key={c.label} title={description} className="min-w-10 flex-1">
              <span className="sr-only">{description}</span>
              <div aria-hidden className="mb-1 flex h-[150px] items-end justify-center gap-0.5 border-b border-separator">
                <div className="h-full w-1/2 max-w-3 overflow-hidden">
                  <BarFill share={share(c.logged, c.total)} className="bg-brand" />
                </div>
                <div className="h-full w-1/2 max-w-3 overflow-hidden">
                  <BarFill share={share(c.active, c.total)} className="bg-purple" />
                </div>
              </div>
              <div aria-hidden className="truncate">{monthLabel(c.label)}</div>
              <div className="text-text-3 tabular">{c.total}</div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** "2026-09" reads as "Sep"; anything else shows as the server sent it. */
function monthLabel(label: string) {
  return /^\d{4}-\d{2}$/.test(label) ? monthFormat.format(new Date(`${label}-15T12:00:00`)) : label;
}
