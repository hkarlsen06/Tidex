import { api } from "@convex/_generated/api";
import { useNavigate, useSearch } from "@tanstack/react-router";
import type { FunctionArgs } from "convex/server";
import { ArrowDownUp, SlidersHorizontal, UsersRound } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/ui/Button";
import { EmptyState } from "@/ui/EmptyState";
import { Select, type SelectOption } from "@/ui/Select";
import { type AdminUser, adminError, dayText, number, relativeTime, useRead } from "./api";
import { type Column, DataTable, ErrorNote, LoadingRows, SearchField, UserBadges, UserLabel } from "./components";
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
  const result = useRead(api.admin.listUsers, { ...args, page, per_page: PER_PAGE });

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

  const [overrides, setOverrides] = useState<Record<string, AdminUser>>({});
  const rows = (current?.users ?? []).map((u) => overrides[u.id] ?? u);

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
    return <UserById key={userId} userId={userId} known={known} onChange={(u) => setOverrides((o) => ({ ...o, [u.id]: u }))} onBack={close} />;
  }

  const columns: Column<AdminUser>[] = [
    {
      id: "user",
      header: "User",
      cell: (u) => (
        <span className="flex items-center gap-2">
          <UserLabel user={u} />
          <UserBadges user={u} />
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

  const versionOptions: SelectOption<string>[] = [{ value: "any", label: "Any version" }, { value: "none", label: "No version reported" }, ...(current?.versions ?? []).map((v) => ({ value: v, label: v }))];

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 basis-60">
          <SearchField label="Search users" placeholder="Name, email or ID" value={search} onChange={setSearch} />
        </div>
        <Button variant="secondary" className="min-h-12" aria-expanded={showFilters} onClick={() => setShowFilters((s) => !s)}>
          <SlidersHorizontal className="size-5" aria-hidden /> Filters{activeFilters > 0 ? ` (${activeFilters})` : ""}
        </Button>
      </div>

      <div className="mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 sm:max-w-md">
        <Select<Sort> label="Sort by" value={filters.sort} onValueChange={(sort) => setFilter("sort", sort)} options={SORTS} />
        <Button variant="secondary" className="min-h-12" aria-label={`Order: ${filters.reverse ? reversed : normal}`} onClick={() => setFilter("reverse", !filters.reverse)}>
          <ArrowDownUp className="size-5" aria-hidden /> {filters.reverse ? reversed : normal}
        </Button>
      </div>

      {showFilters && (
        <div className="mb-4 grid gap-3 rounded-lg bg-surface p-4 sm:grid-cols-2 lg:grid-cols-4">
          <Select label="Account" value={filters.account} onValueChange={(v) => setFilter("account", v)} options={[{ value: "any", label: "Any account" }, { value: "admins", label: "Admins" }, { value: "non_admins", label: "Not admins" }, { value: "banned", label: "Banned" }, { value: "not_banned", label: "Not banned" }]} />
          <Select label="Language" value={filters.language} onValueChange={(v) => setFilter("language", v)} options={[ANY, { value: "en", label: "English" }, { value: "no", label: "Norwegian" }]} />
          <Select label="Sign-in" value={filters.provider} onValueChange={(v) => setFilter("provider", v)} options={[ANY, { value: "apple", label: "Apple" }, { value: "google", label: "Google" }, { value: "email", label: "Email" }, { value: "phone", label: "Phone" }]} />
          <Select label="Signed up" value={filters.signedUp} onValueChange={(v) => setFilter("signedUp", v)} options={[ANY, { value: "1", label: "24 hours" }, { value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }]} />
          <Select label="Activity" value={filters.activity} onValueChange={(v) => setFilter("activity", v)} options={[ANY, { value: "a1", label: "Active in last 24 hours" }, { value: "a7", label: "Active in last 7 days" }, { value: "a30", label: "Active in last 30 days" }, { value: "i30", label: "Inactive for 30 days+" }, { value: "i90", label: "Inactive for 90 days+" }]} />
          <Select label="Shifts" value={filters.shifts} onValueChange={(v) => setFilter("shifts", v)} options={USAGE("shifts")} />
          <Select label="Messages" value={filters.messages} onValueChange={(v) => setFilter("messages", v)} options={USAGE("messages")} />
          <Select label="Friends" value={filters.friends} onValueChange={(v) => setFilter("friends", v)} options={USAGE("friends")} />
          <Select label="App version" value={filters.appVersion} onValueChange={(v) => setFilter("appVersion", v)} options={versionOptions} />
          {openedSince && <p className="self-end pb-3 text-footnote text-text-2">Opened the app since {dayText(openedSince)}</p>}
          <div className="self-end sm:col-span-2 lg:col-span-1">
            <Button variant="plain" disabled={activeFilters === 0} onClick={clear}>
              Clear
            </Button>
          </div>
        </div>
      )}

      {result.error !== undefined && <ErrorNote message={adminError(result.error)} />}
      <p className="mb-2 px-1 text-subheadline text-text-2" aria-live="polite">
        {current ? `${number(current.total)} ${current.total === 1 ? "user" : "users"}` : ""}
      </p>
      {current === null ? (
        <LoadingRows />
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
                  <span className="flex gap-1">
                    <UserBadges user={u} />
                  </span>
                </span>
                <span className="mt-1 block ps-12 text-caption text-text-3">
                  {u.lastActiveAt ? `Active ${relativeTime(u.lastActiveAt)}` : "Never active"} · {number(u.shiftCount)} shifts
                </span>
              </span>
            )}
          />
          {current.users.length < current.total && (
            <div className="mt-4 flex justify-center">
              <Button variant="secondary" loading={result.loading} onClick={() => setPaging({ key: requestKey, page: page + 1 })}>
                Load more
              </Button>
            </div>
          )}
        </>
      )}
    </>
  );
}

/** The detail for an id: the row from the list when it is loaded, else one fetched by id. */
function UserById({ userId, known, onChange, onBack }: { userId: string; known: AdminUser | null; onChange: (user: AdminUser) => void; onBack: () => void }) {
  const lookup = useRead(api.admin.listUsers, known ? null : { page: 1, per_page: 5, search: userId });
  const user = known ?? lookup.data?.users.find((u) => u.id === userId) ?? null;
  if (user) return <UserDetail user={user} onChange={onChange} onBack={onBack} />;
  if (lookup.error !== undefined) return <ErrorNote message={adminError(lookup.error)} />;
  if (lookup.data) return <EmptyState icon={UsersRound} title="User not found" />;
  return <LoadingRows rows={2} />;
}
