import { api } from "@convex/_generated/api";
import { Link, useSearch } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { Circle, ListChecks, Megaphone, ShieldHalf, UserRoundCog, UsersRound, UserRoundX, type LucideIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { localDate } from "@/features/shifts/dates";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { Collapse } from "@/ui/Collapse";
import { EmptyState } from "@/ui/EmptyState";
import { Sheet } from "@/ui/Sheet";
import { Swap } from "@/ui/Swap";
import { useRowMotion } from "@/ui/rowMotion";
import { type AdminAuditEntry, blank, dateTimeText, humanize } from "./api";
import { type Column, DataTable, fieldButton, GroupHeader, LoadingRows, oneLine, Present, SearchField, useSheet } from "./components";
import { useLast } from "@/ui/useLast";

const dayHeader = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const timeFormat = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

function iconFor(action: string): LucideIcon {
  if (action.includes("ban")) return UserRoundX;
  if (action.includes("admin")) return ShieldHalf;
  if (action.includes("impersonat")) return UserRoundCog;
  if (action.includes("share")) return UsersRound;
  if (action.includes("broadcast")) return Megaphone;
  return Circle;
}

const dayKey = (iso: string) => localDate(Date.parse(iso));

/** Metadata as sorted key/value text, skipping nulls. */
function details(entry: AdminAuditEntry) {
  return Object.entries((entry.metadata ?? {}) as Record<string, unknown>)
    .filter(([, value]) => value !== null && value !== undefined)
    .map(([key, value]) => ({ key: humanize(key), value: typeof value === "string" ? value : JSON.stringify(value) }))
    .sort((a, b) => a.key.localeCompare(b.key));
}

/** AdminAuditLogView: the last 300 admin actions grouped by day, searchable, with each entry's details. */
export function AuditLog() {
  const { user } = useSearch({ from: "/_app/settings/admin/audit" });
  const fresh = useQuery(api.admin.auditLog, { limit: 300, ...(user ? { target_filter: user } : {}) });
  // Showing everyone keeps one user's entries on screen, dimmed, until everyone's arrive.
  const shown = useLast(fresh && { page: fresh, user });
  const page = shown?.page;
  const stale = fresh === undefined && shown !== undefined;
  const [query, setQuery] = useState("");
  const entry = useSheet<AdminAuditEntry>();
  const [limit, setLimit] = useState(100);
  const rowMotion = useRowMotion();

  const days = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matches = (page?.entries ?? []).filter((e) => !needle || [humanize(e.action), e.adminEmail, e.targetEmail].some((s) => s?.toLowerCase().includes(needle)));
    const groups = new Map<string, AdminAuditEntry[]>();
    for (const entry of matches.slice(0, limit)) {
      const key = dayKey(entry.createdAt);
      groups.set(key, [...(groups.get(key) ?? []), entry]);
    }
    return Object.assign([...groups.entries()].sort(([a], [b]) => b.localeCompare(a)), { more: matches.length > limit });
  }, [page, query, limit]);

  const columns: Column<AdminAuditEntry>[] = [
    {
      id: "action",
      header: "Action",
      cell: (e) => {
        const Icon = iconFor(e.action);
        return (
          <span className="flex items-center gap-2.5 font-medium whitespace-normal text-text">
            <Icon className="size-4 shrink-0 text-text-2" aria-hidden />
            {humanize(e.action)}
          </span>
        );
      },
    },
    { id: "target", header: "Target", cell: (e) => <span className={cn(oneLine, "text-text-2")}>{blank(e.targetEmail) ?? "–"}</span> },
    { id: "admin", header: "By", cell: (e) => <span className={cn(oneLine, "text-text-2")}>{e.adminEmail ?? "System"}</span> },
    { id: "time", header: "Time", cell: (e) => <span className="tabular-nums text-text-2">{timeFormat.format(new Date(e.createdAt))}</span> },
  ];

  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="min-w-0 grow basis-52">
          <SearchField label="Search audit log" placeholder="Action or email" value={query} onChange={setQuery} />
        </div>
        {user && (
          <Link to="/settings/admin/audit" search={{}} className={cn(fieldButton, "animate-fade-in")}>
            Show everyone
          </Link>
        )}
      </div>
      {/* A search or another person swaps the whole list; Show more grows it, with the new days and rows sliding in. */}
      <div aria-busy={stale || undefined} className={cn("transition-opacity duration-200", stale && "opacity-60 delay-300")}>
        <Swap id={page === undefined ? "loading" : days.length === 0 ? `empty-${query.trim()}` : `${shown?.user ?? ""}:${query.trim()}`}>
          <Present>
            {page === undefined ? (
              <LoadingRows />
            ) : days.length === 0 ? (
              <EmptyState icon={ListChecks} title={query ? "No matches" : "No audit entries"} />
            ) : (
              <AnimatePresence initial={false}>
                {days.map(([key, entries]) => (
                  <motion.section key={key} {...rowMotion}>
                    <div className="pb-6">
                      <GroupHeader>{dayHeader.format(new Date(`${key}T12:00:00`))}</GroupHeader>
                      <DataTable
                        caption={dayHeader.format(new Date(`${key}T12:00:00`))}
                        rows={entries}
                        rowKey={(e) => e.id}
                        columns={columns}
                        onOpen={entry.show}
                        mobile={(e) => {
                          const Icon = iconFor(e.action);
                          return (
                            <span className="flex items-start gap-3">
                              <Icon className="mt-1 size-4 shrink-0 text-text-2" aria-hidden />
                              <span className="min-w-0">
                                <span className="block text-body font-semibold text-text">{humanize(e.action)}</span>
                                {blank(e.targetEmail) && <span className="block truncate text-footnote text-text-2">{e.targetEmail}</span>}
                                <span className="mt-0.5 block text-caption wrap-anywhere text-text-3 tabular-nums">
                                  {e.adminEmail ?? "System"} · {timeFormat.format(new Date(e.createdAt))}
                                </span>
                              </span>
                            </span>
                          );
                        }}
                      />
                    </div>
                  </motion.section>
                ))}
              </AnimatePresence>
            )}
          </Present>
        </Swap>
      </div>
      <Collapse open={days.more}>
        <div className="mb-6 flex justify-center">
          <Button variant="secondary" onClick={() => setLimit((n) => n + 100)}>
            Show more
          </Button>
        </div>
      </Collapse>
      <AuditEntrySheet entry={entry.value} open={entry.open} onClose={entry.hide} />
    </>
  );
}

/** One entry's details. It stays mounted with the last entry after it closes, so it slides away with it. */
function AuditEntrySheet({ entry, open, onClose }: { entry: AdminAuditEntry | null; open: boolean; onClose: () => void }) {
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={entry ? humanize(entry.action) : ""}
      description={entry ? `${dateTimeText(entry.createdAt)} · ${entry.adminEmail ?? "System"}` : undefined}
    >
      {entry && (
        <>
          {blank(entry.targetEmail) && <p className="label-inset-lg mb-3 text-subheadline wrap-anywhere text-text-2">Target: {entry.targetEmail}</p>}
          {details(entry).length === 0 ? (
            <p className="label-inset-lg text-footnote text-text-3">No details</p>
          ) : (
            <dl className="grouped-separators overflow-hidden rounded-lg bg-surface shadow-subtle">
              {details(entry).map((row) => (
                <div key={row.key} className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-footnote wrap-anywhere">
                  <dt className="text-text">{row.key}</dt>
                  <dd className="min-w-0 font-mono text-text-2">{row.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </>
      )}
    </Sheet>
  );
}
