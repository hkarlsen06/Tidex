import { api } from "@convex/_generated/api";
import { useNavigate, useSearch } from "@tanstack/react-router";
import type { FunctionArgs } from "convex/server";
import { ArrowDownUp, SlidersHorizontal, UsersRound } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { Collapse } from "@/ui/Collapse";
import { EmptyState } from "@/ui/EmptyState";
import { Select, type SelectOption } from "@/ui/Select";
import { Swap } from "@/ui/Swap";
import { type AdminUser, adminError, dayText, number, relativeTime, useRead } from "./api";
import { type Column, CountLine, DataTable, ErrorNote, fieldButton, LoadingRows, Pane, Present, RefreshButton, SearchField, UserBadges, UserLabel } from "./components";
import { UserDetail } from "./UserDetail";

type ListArgs = FunctionArgs<typeof api.admin.listUsers>;
type Sort = NonNullable<ListArgs["sort"]>;
const PER_PAGE = 30;

const SORTS: SelectOption<Sort>[] = [
  { value: "name", label: "Name" },
  { value: "newest", label: "Signed up" },
  { value: "last_sign_in", label: "Last sign-in" },
  { value: "last_active", label: "Last active" },
  { value: "shifts", label: "Shifts" },
  { value: "messages", label: "Messages" },
  { value: "friends", label: "Friends" },
];

const direction = (sort: Sort): [string, string] =>
  sort === "name" ? ["A to Z", "Z to A"] : sort === "shifts" || sort === "messages" || sort === "friends" ? ["Most first", "Fewest first"] : ["Newest first", "Oldest first"];

type Filters = {
  sort: Sort;
  reverse: boolean;
  account: string;
  language: string;
  provider: string;
  signedUp: string;
  activity: string;
  shifts: string;
  messages: string;
  friends: string;
  appVersion: string;
};
const NO_FILTERS = { account: "any", language: "any", provider: "any", signedUp: "any", activity: "any", shifts: "any", messages: "any", friends: "any", appVersion: "any" };
const DEFAULTS: Filters = { sort: "name", reverse: false, ...NO_FILTERS };

const ANY = { value: "any", label: "Any" };
const USAGE = (what: string): SelectOption<string>[] => [{ value: "any", label: `Any ${what}` }, { value: "with", label: `Has ${what}` }, { value: "without", label: `No ${what}` }];

/** The arguments of admin:listUsers. Convex rejects null, so unset filters are left out. */
function toArgs(f: Filters, openedSince: string | undefined): ListArgs {
  const args: ListArgs = {
    sort: f.sort,
    reverse: f.reverse,
    account: f.account as NonNullable<ListArgs["account"]>,
    shifts: f.shifts as NonNullable<ListArgs["shifts"]>,
    messages: f.messages as NonNullable<ListArgs["messages"]>,
    friends: f.friends as NonNullable<ListArgs["friends"]>,
  };
  if (openedSince) args.opened_since = openedSince;
  if (f.language !== "any") args.language = f.language as "no" | "en";
  if (f.provider !== "any") args.provider = f.provider;
  if (f.signedUp !== "any") args.signed_up_days = Number(f.signedUp);
  if (f.appVersion !== "any") args.app_version = f.appVersion;
  const [, kind, days] = /^([ai])(\d+)$/.exec(f.activity) ?? [];
  if (kind === "a") args.active_days = Number(days);
  if (kind === "i") args.inactive_days = Number(days);
  return args;
}

function useDebounced<T>(value: T, ms: number) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

/** AdminUsersView: a searchable, sortable, filterable table of accounts, and one account's detail. */
export function Users() {
  const { user: userId, since } = useSearch({ from: "/_app/settings/admin/users" });
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<Filters>(DEFAULTS);
  const [openedSince, setOpenedSince] = useState(since);
  const [showFilters, setShowFilters] = useState(false);
  const query = useDebounced(search.trim(), 300);

  const args = useMemo(() => ({ ...toArgs(filters, openedSince), ...(query ? { search: query } : {}) }), [filters, openedSince, query]);
  const requestKey = JSON.stringify(args);
  const [paging, setPaging] = useState({ key: requestKey, page: 1 });
  const page = paging.key === requestKey ? paging.page : 1;
  const [refresh, setRefresh] = useState(0);
  const result = useRead(api.admin.listUsers, { ...args, page, per_page: PER_PAGE }, refresh);

  const [loaded, setLoaded] = useState<{ key: string; users: AdminUser[]; total: number; versions: string[] }>({ key: "", users: [], total: 0, versions: [] });
  useEffect(() => {
    if (!result.data) return;
    const { users, totalCount, appVersions } = result.data;
    setLoaded((prev) => {
      const base = prev.key === requestKey && page > 1 ? prev.users : [];
      const known = new Set(base.map((u) => u.id));
      return { key: requestKey, users: [...base, ...users.filter((u) => !known.has(u.id))], total: totalCount, versions: appVersions };
    });
  }, [result.data, requestKey, page]);
  const current = loaded.key === requestKey ? loaded : null;
  // A new search, filter or sort keeps the last results on screen, dimmed, until its own arrive.
  const shown = current ?? (loaded.key ? loaded : null);
  const stale = current === null && shown !== null;

  const [overrides, setOverrides] = useState<Record<string, AdminUser>>({});
  const rows = (shown?.users ?? []).map((u) => overrides[u.id] ?? u);

  const setFilter = <K extends keyof Filters>(key: K, value: Filters[K]) => setFilters((f) => ({ ...f, [key]: value }));
  const activeFilters = Object.entries(NO_FILTERS).filter(([key, value]) => filters[key as keyof Filters] !== value).length + (openedSince ? 1 : 0);
  const [normal, reversed] = direction(filters.sort);
  const clear = () => {
    setFilters((f) => ({ ...f, ...NO_FILTERS }));
    setOpenedSince(undefined);
  };

  const open = (user: AdminUser) => void navigate({ to: "/settings/admin/users", search: { user: user.id }, replace: false });
  const close = () => void navigate({ to: "/settings/admin/users", search: {} });

  if (userId) {
    const known = rows.find((u) => u.id === userId) ?? overrides[userId] ?? null;
    return (
      <Pane id={userId} depth={1}>
        <UserById userId={userId} known={known} onChange={(u) => setOverrides((o) => ({ ...o, [u.id]: u }))} onBack={close} />
      </Pane>
    );
  }

  const columns: Column<AdminUser>[] = [
    {
      id: "user",
      header: "User",
      cell: (u) => (
        <span className="flex items-center gap-2">
          <UserLabel user={u} />
          <span className="flex flex-col items-end gap-1"><UserBadges user={u} /></span>
        </span>
      ),
    },
    { id: "created", header: "Signed up", cell: (u) => <span className="whitespace-nowrap text-text-2">{dayText(u.createdAt)}</span> },
    { id: "active", header: "Last active", cell: (u) => <span className="whitespace-nowrap text-text-2">{u.lastActiveAt ? relativeTime(u.lastActiveAt) : "Never"}</span> },
    { id: "shifts", header: "Shifts", align: "end", cell: (u) => number(u.shiftCount) },
    { id: "messages", header: "Messages", align: "end", cell: (u) => number(u.messageCount) },
    { id: "friends", header: "Friends", align: "end", cell: (u) => number(u.friendCount) },
    { id: "version", header: "App version", wideOnly: true, cell: (u) => <span className="text-text-2">{u.appVersion ?? "–"}</span> },
  ];

  const versionOptions: SelectOption<string>[] = [{ value: "any", label: "Any version" }, { value: "none", label: "No version reported" }, ...(shown?.versions ?? []).map((v) => ({ value: v, label: v }))];

  return (
    <Pane id="" depth={0}>
      <div className="mb-4 grid grid-cols-[minmax(0,1fr)_auto] gap-2 lg:grid-cols-[minmax(0,1fr)_auto_11rem_auto]">
        <SearchField label="Search users" placeholder="Name, email or ID" value={search} onChange={setSearch} />
        <button type="button" className={fieldButton} aria-expanded={showFilters} onClick={() => setShowFilters((s) => !s)}>
          <SlidersHorizontal className="size-5 text-text-2" aria-hidden /> Filters{activeFilters > 0 ? ` (${activeFilters})` : ""}
        </button>
        <Select<Sort> label="Sort by" hideLabel value={filters.sort} onValueChange={(sort) => setFilter("sort", sort)} options={SORTS} />
        <button type="button" className={fieldButton} aria-label={`Order: ${filters.reverse ? reversed : normal}`} onClick={() => setFilter("reverse", !filters.reverse)}>
          <ArrowDownUp className="size-5 text-text-2" aria-hidden />
          {/* Both directions share one cell, so flipping the order doesn't resize the toolbar. */}
          <span className="grid">
            <span className={cn("col-start-1 row-start-1", filters.reverse && "invisible")}>{normal}</span>
            <span className={cn("col-start-1 row-start-1", !filters.reverse && "invisible")}>{reversed}</span>
          </span>
        </button>
      </div>

      <Collapse open={showFilters}>
        <div className="mb-4 grid grid-cols-[repeat(auto-fit,minmax(min(14rem,100%),1fr))] gap-3 rounded-lg bg-surface p-4 shadow-subtle">
          <Select label="Account" value={filters.account} onValueChange={(v) => setFilter("account", v)} options={[{ value: "any", label: "Any account" }, { value: "admins", label: "Admins" }, { value: "non_admins", label: "Not admins" }, { value: "banned", label: "Banned" }, { value: "not_banned", label: "Not banned" }]} />
          <Select label="Language" value={filters.language} onValueChange={(v) => setFilter("language", v)} options={[ANY, { value: "en", label: "English" }, { value: "no", label: "Norwegian" }]} />
          <Select label="Sign-in" value={filters.provider} onValueChange={(v) => setFilter("provider", v)} options={[ANY, { value: "apple", label: "Apple" }, { value: "google", label: "Google" }, { value: "email", label: "Email" }, { value: "phone", label: "Phone" }]} />
          <Select label="Signed up" value={filters.signedUp} onValueChange={(v) => setFilter("signedUp", v)} options={[ANY, { value: "1", label: "24 hours" }, { value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }]} />
          <Select label="Activity" value={filters.activity} onValueChange={(v) => setFilter("activity", v)} options={[ANY, { value: "a1", label: "Active in last 24 hours" }, { value: "a7", label: "Active in last 7 days" }, { value: "a30", label: "Active in last 30 days" }, { value: "i30", label: "Inactive for 30 days+" }, { value: "i90", label: "Inactive for 90 days+" }]} />
          <Select label="Shifts" value={filters.shifts} onValueChange={(v) => setFilter("shifts", v)} options={USAGE("shifts")} />
          <Select label="Messages" value={filters.messages} onValueChange={(v) => setFilter("messages", v)} options={USAGE("messages")} />
          <Select label="Friends" value={filters.friends} onValueChange={(v) => setFilter("friends", v)} options={USAGE("friends")} />
          <Select label="App version" value={filters.appVersion} onValueChange={(v) => setFilter("appVersion", v)} options={versionOptions} />
          {openedSince && <p className="self-end pb-3 text-footnote text-text-2 tabular">Opened the app since {dayText(openedSince)}</p>}
          <div className="self-end">
            <Button variant="plain" disabled={activeFilters === 0} onClick={clear}>
              Clear
            </Button>
          </div>
        </div>
      </Collapse>

      <ErrorNote message={result.error !== undefined ? adminError(result.error) : null} className="pb-4" />
      <div className="flex items-start justify-between pe-4">
        <CountLine>{shown ? `${number(shown.total)} ${shown.total === 1 ? "user" : "users"}` : ""}</CountLine>
        {result.error !== undefined && <RefreshButton onClick={() => setRefresh((n) => n + 1)} />}
      </div>
      {/* The dimming waits a moment, so a quick answer swaps the list without a flicker. */}
      <div aria-busy={(stale && result.loading) || undefined} className={cn("transition-opacity duration-200", stale && result.loading && "opacity-60 delay-300")}>
        <Swap id={shown === null ? "loading" : rows.length === 0 ? "empty" : shown.key}>
          <Present>
            {shown === null ? (
              result.error === undefined && <LoadingRows />
            ) : rows.length === 0 ? (
              <EmptyState icon={UsersRound} title="No users" />
            ) : (
              <>
                <DataTable
                  caption="Users"
                  rows={rows}
                  rowKey={(u) => u.id}
                  columns={columns}
                  onOpen={open}
                  mobile={(u) => (
                    <span className="block">
                      <span className="flex items-center justify-between gap-2">
                        <UserLabel user={u} />
                        {/* Two badges stack on a narrow phone rather than push the name out. */}
                        <span className="flex flex-wrap justify-end gap-1">
                          <UserBadges user={u} />
                        </span>
                      </span>
                      <span className="mt-1 block ps-12 text-caption text-text-3 tabular">
                        {u.lastActiveAt ? `Active ${relativeTime(u.lastActiveAt)}` : "Never active"} · {number(u.shiftCount)} shifts
                      </span>
                    </span>
                  )}
                />
                {shown.users.length < shown.total && (
                  <div className="mt-4 flex justify-center">
                    <Button variant="secondary" loading={result.loading && !stale} disabled={stale} onClick={() => setPaging({ key: requestKey, page: page + 1 })}>
                      Load more
                    </Button>
                  </div>
                )}
              </>
            )}
          </Present>
        </Swap>
      </div>
    </Pane>
  );
}

/** The detail for an id: the row from the list when it is loaded, else one fetched by id. */
function UserById({ userId, known, onChange, onBack }: { userId: string; known: AdminUser | null; onChange: (user: AdminUser) => void; onBack: () => void }) {
  const lookup = useRead(api.admin.listUsers, known ? null : { page: 1, per_page: 5, search: userId });
  const user = known ?? lookup.data?.users.find((u) => u.id === userId) ?? null;
  const state = user ? "user" : lookup.error !== undefined ? "error" : lookup.data ? "missing" : "loading";
  return (
    <Swap id={state}>
      <Present>
        {user ? (
          <UserDetail user={user} onChange={onChange} onBack={onBack} />
        ) : lookup.error !== undefined ? (
          <ErrorNote message={adminError(lookup.error)} />
        ) : lookup.data ? (
          <EmptyState icon={UsersRound} title="User not found" />
        ) : (
          <LoadingRows rows={2} />
        )}
      </Present>
    </Swap>
  );
}
