import { api } from "@convex/_generated/api";
import { Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { ChartBar, Flag, ListChecks, Megaphone, MessagesSquare, Share2, UsersRound } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { ListRow, ListSection } from "@/ui/List";
import { adminError, localTimeZone, useRead } from "./api";
import { AreaChart, BarChart } from "./charts";
import { Badge, ErrorNote, GroupHeader, InlineSwap, RefreshButton, StatTile, TileRow, usePop } from "./components";

const hourFormat = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false });
const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "numeric" });

/** AdminSettingsView: what needs attention, the people who opened the app, and a link per tool. */
export function Overview() {
  const [refresh, setRefresh] = useState(0);
  const chart = useRead(api.admin.activeUsersChart, { time_zone: localTimeZone() }, refresh);
  const users = useRead(api.admin.listUsers, { page: 1, per_page: 1 }, refresh);
  const feedback = useQuery(api.admin.feedback, { limit: 100 });
  const reports = useQuery(api.admin.reports, { status: "open", limit: 1 });
  const unanswered = feedback?.feedback.filter((f) => !f.response?.trim()).length;
  const openReports = reports?.total;
  const error = chart.error ?? users.error;
  // A refresh keeps the charts and count up while the new ones load.
  const totalUsers = users.latest?.totalCount;

  const hours = chart.latest?.hours ?? [];
  const days = chart.latest?.days ?? [];
  const hourSince = hours[0]?.start;
  const daySince = days[0]?.date ? new Date(`${days[0].date}T00:00:00`).toISOString() : undefined;

  return (
    <>
      <ErrorNote message={error !== undefined ? adminError(error) : null} className="pb-4" />
      <GroupHeader action={<RefreshButton loading={chart.loading || users.loading} onClick={() => setRefresh((n) => n + 1)} />}>Users who opened the app</GroupHeader>
      <div className="mb-6 grid grid-cols-[repeat(auto-fit,minmax(min(19rem,100%),1fr))] gap-x-6 gap-y-2">
        <Panel title="Last 24 hours" caption={hours.length ? `${hours[hours.length - 1].users} this hour` : "–"} to={hourSince}>
          <BarChart label="Users who opened the app per hour, last 24 hours" points={hours.map((h) => ({ label: hourFormat.format(new Date(h.start)), value: h.users }))} every={6} />
        </Panel>
        <Panel title="Last 30 days" caption={days.length ? `${days[days.length - 1].users} today` : "–"} to={daySince}>
          <AreaChart label="Users who opened the app per day, last 30 days" points={days.map((d) => ({ label: dayFormat.format(new Date(`${d.date}T12:00:00`)), value: d.users }))} every={10} />
        </Panel>
      </div>

      <TileRow count={3} className="mb-6">
        <StatTile label="Unanswered" value={unanswered} icon={MessagesSquare} to="/settings/admin/feedback" />
        <StatTile label="Open reports" value={openReports} icon={Flag} tint="text-danger" to="/settings/admin/reports" />
        <StatTile label="Users" value={totalUsers} icon={UsersRound} tint="text-purple" to="/settings/admin/users" />
      </TileRow>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-6 md:grid-cols-2">
        <div>
          <ListSection header="Inbox">
            <ListRow to="/settings/admin/feedback" title="Feedback" icon={MessagesSquare} trailing={<Count n={unanswered} />} />
            <ListRow to="/settings/admin/reports" title="Reports" icon={Flag} iconClassName="text-danger" trailing={<Count n={openReports} danger />} />
          </ListSection>
          <ListSection header="Insights">
            <ListRow to="/settings/admin/stats" title="Stats" icon={ChartBar} />
          </ListSection>
        </div>
        <div>
          <ListSection header="People">
            <ListRow to="/settings/admin/users" title="Users" icon={UsersRound} iconClassName="text-purple" />
            <ListRow to="/settings/admin/shares" title="Shares" icon={Share2} iconClassName="text-success" />
          </ListSection>
          <ListSection header="Tools">
            <ListRow to="/settings/admin/broadcast" title="Broadcast" icon={Megaphone} iconClassName="text-warning" />
            <ListRow to="/settings/admin/audit" title="Audit log" icon={ListChecks} iconClassName="text-text-2" />
          </ListSection>
        </div>
      </div>
    </>
  );
}

/** A row's count badge, which pops in once the count loads or a new item arrives, and goes when it reaches 0. */
function Count({ n, danger }: { n: number | undefined; danger?: boolean }) {
  const pop = usePop(0.8);
  return (
    <AnimatePresence initial={false}>
      {!!n && (
        <motion.span
          key="count"
          className="inline-flex"
          {...pop}
        >
          <Badge tone={danger ? "danger" : "brand"}>{n}</Badge>
        </motion.span>
      )}
    </AnimatePresence>
  );
}

/** One chart panel. It opens the users who opened the app in that period. */
function Panel({ title, caption, to, children }: { title: string; caption: string; to?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-surface p-4 shadow-subtle">
      {/* The header keeps the link's height before the data arrives, so the chart doesn't drop when it does. */}
      <div className="mb-2 flex min-h-11 items-start justify-between gap-3">
        <div>
          <h3 className="text-caption text-text-2">{title}</h3>
          <InlineSwap id={caption === "–" ? "missing" : "loaded"} className="text-footnote font-semibold text-text tabular-nums">
            {caption}
          </InlineSwap>
        </div>
        {to && (
          <Link to="/settings/admin/users" search={{ since: to }} className="press-control -me-3 inline-flex min-h-11 animate-fade-in items-center rounded-full px-3 text-footnote font-medium text-link hover:bg-surface-2 active:bg-surface-2">
            Show users
          </Link>
        )}
      </div>
      {children}
    </div>
  );
}
