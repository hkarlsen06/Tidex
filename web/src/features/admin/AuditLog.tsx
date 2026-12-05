import { api } from "@convex/_generated/api";
import { Link, useSearch } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { Circle, ListChecks, Megaphone, ShieldHalf, UserRoundCog, UsersRound, UserRoundX, type LucideIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { EmptyState } from "@/ui/EmptyState";
import { type AdminAuditEntry, blank, dateTimeText, humanize } from "./api";
import { type Column, DataTable, LoadingRows, oneLine, SearchField } from "./components";
import { Sheet } from "@/ui/Sheet";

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

const dayKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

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
  const page = useQuery(api.admin.auditLog, { limit: 300, ...(user ? { target_filter: user } : {}) });
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<AdminAuditEntry | null>(null);
  const [limit, setLimit] = useState(100);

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
          <span className="flex items-center gap-2.5 font-medium text-text">
            <Icon className="size-4 shrink-0 text-text-2" aria-hidden />
            {humanize(e.action)}
          </span>
        );
      },
    },
    { id: "target", header: "Target", cell: (e) => <span className={cn(oneLine, "text-text-2")}>{blank(e.targetEmail) ?? "–"}</span> },
    { id: "admin", header: "By", cell: (e) => <span className={cn(oneLine, "text-text-2")}>{e.adminEmail ?? "System"}</span> },
    { id: "time", header: "Time", cell: (e) => <span className="tabular text-text-2">{timeFormat.format(new Date(e.createdAt))}</span> },
  ];

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-title3 font-semibold text-text">{user ? "Audit history" : "Audit log"}</h2>
        {user && (
          <Link to="/settings/admin/audit" search={{}} className="inline-flex min-h-11 items-center rounded-full px-3 text-callout font-semibold text-link hover:underline">
            Show everyone
          </Link>
        )}
      </div>
      <div className="mb-4 max-w-xl">
        <SearchField label="Search audit log" placeholder="Action or email" value={query} onChange={setQuery} />
      </div>
      {page === undefined ? (
        <LoadingRows />
      ) : days.length === 0 ? (
        <EmptyState icon={ListChecks} title={query ? "No matches" : "No audit entries"} />
      ) : (
        days.map(([key, entries]) => (
          <section key={key} className="mb-6">
            <h3 className="mb-1.5 px-4 text-footnote font-medium text-text-2 uppercase">{dayHeader.format(new Date(`${key}T12:00:00`))}</h3>
            <DataTable
              caption={dayHeader.format(new Date(`${key}T12:00:00`))}
              rows={entries}
              rowKey={(e) => e.id}
              columns={columns}
              onOpen={setOpen}
              mobile={(e) => {
                const Icon = iconFor(e.action);
                return (
                  <span className="flex items-start gap-3">
                    <Icon className="mt-1 size-4 shrink-0 text-text-2" aria-hidden />
                    <span className="min-w-0">
                      <span className="block text-body font-semibold text-text">{humanize(e.action)}</span>
                      {blank(e.targetEmail) && <span className="block truncate text-footnote text-text-2">{e.targetEmail}</span>}
                      <span className="block text-caption text-text-3">
                        {e.adminEmail ?? "System"} · {timeFormat.format(new Date(e.createdAt))}
                      </span>
                    </span>
                  </span>
                );
              }}
            />
          </section>
        ))
      )}
      {days.more && (
        <div className="mb-6 flex justify-center">
          <Button variant="secondary" onClick={() => setLimit((n) => n + 100)}>
            Show more
          </Button>
        </div>
      )}
      {open && (
        <Sheet open onOpenChange={(o) => !o && setOpen(null)} title={humanize(open.action)} description={`${dateTimeText(open.createdAt)} · ${open.adminEmail ?? "System"}`}>
          {blank(open.targetEmail) && <p className="mb-3 text-subheadline text-text-2">Target: {open.targetEmail}</p>}
          {details(open).length === 0 ? (
            <p className="text-footnote text-text-3">No details</p>
          ) : (
            <dl className="overflow-hidden rounded-lg bg-surface [&>div:not(:last-child)]:border-b [&>div:not(:last-child)]:border-separator">
              {details(open).map((row) => (
                <div key={row.key} className="flex flex-wrap justify-between gap-x-4 px-4 py-2.5 text-footnote">
                  <dt className="text-text">{row.key}</dt>
                  <dd className="min-w-0 font-mono break-all text-text-2">{row.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </Sheet>
      )}
    </>
  );
}
