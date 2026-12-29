import { api } from "@convex/_generated/api";
import { useNavigate } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { Bell, Calendar, ChartColumn, Clock, ListChecks, MessagesSquare, Share2, ShieldHalf, UserRoundCog, UserRoundX } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useState } from "react";
import { useViewer } from "@/data/viewer";
import { Avatar } from "@/ui/Avatar";
import { ListRow, ListSection } from "@/ui/List";
import { spring } from "@/ui/motion";
import { Spinner } from "@/ui/Spinner";
import { Swap } from "@/ui/Swap";
import { type AdminUser, SUPERADMIN_USER_ID, adminError, dayText, relativeTime, useRead, userDisplayName } from "./api";
import { Badge, BackButton, ErrorNote, Fact, FactGroup, LoadingFacts, Present, StatTile, TileRow, usePop } from "./components";
import { markBannerChange } from "./ImpersonationBanner";
import { UserStatsSections, WageSetupSections } from "./UserSections";
import { canToggleBan, useUserActions } from "./userActions";

const MIN_REASON = 5;

/** AdminUserDetailView: who they are, how they use the app, their pay setup, and what an admin can do. */
export function UserDetail({ user: initial, onChange, onBack, backLabel }: { user: AdminUser; onChange: (user: AdminUser) => void; onBack: () => void; backLabel: string }) {
  const viewer = useViewer();
  const [user, setUser] = useState(initial);
  const stats = useRead(api.admin.userStats, { user_id: user.id });
  const wage = useRead(api.admin.userWageSetup, { user_id: user.id });
  const actions = useUserActions();
  const viewerIsSuperadmin = viewer.id === SUPERADMIN_USER_ID;
  const canToggleAdmin = viewerIsSuperadmin && !user.isSuperAdmin;
  const canImpersonate = !user.isAdmin || canToggleAdmin;
  const name = userDisplayName(user);
  const apply = (next: AdminUser | null) => {
    if (!next) return;
    setUser(next);
    onChange(next);
  };

  return (
    <div>
      <BackButton onClick={onBack}>{backLabel}</BackButton>
      <header className="mb-5 flex flex-col items-center gap-2 text-center sm:flex-row sm:items-center sm:gap-4 sm:text-start">
        <Avatar src={user.avatarUrl} name={name} size={64} decorative />
        <div className="min-w-0">
          <h2 className="text-title font-bold tracking-tight wrap-anywhere text-text">{name}</h2>
          <div className="mt-1 flex flex-wrap justify-center gap-1.5 sm:justify-start">
            <LiveBadges user={user} />
          </div>
        </div>
      </header>

      <TileRow count={3} className="mb-6">
        <StatTile label="Shifts" value={stats.data?.shiftCount} icon={Calendar} />
        <StatTile label="Last 30 days" value={stats.data?.shiftsLast30Days} icon={Clock} tint="text-success" />
        <StatTile label="Messages" value={stats.data?.messagesSent} icon={MessagesSquare} tint="text-purple" />
      </TileRow>
      <ErrorNote message={stats.error !== undefined || wage.error !== undefined ? adminError(stats.error ?? wage.error) : null} className="pb-6" />

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-6 lg:grid-cols-2">
        <div>
          <FactGroup title="Account">
            {user.email && <Fact label="Email">{user.email}</Fact>}
            <Fact label="User ID" mono>{user.id}</Fact>
          </FactGroup>
          <FactGroup title="Activity">
            <Fact label="Signed up">{dayText(user.createdAt)}</Fact>
            <Fact label="Broadcast language">{user.language === "no" ? "Norwegian" : "English"}</Fact>
            <Fact label="Last active">{user.lastActiveAt ? relativeTime(user.lastActiveAt) : "Never"}</Fact>
            <Fact label="Last sign-in">{user.lastSignInAt ? relativeTime(user.lastSignInAt) : "Never"}</Fact>
          </FactGroup>

          <ListSection header="Actions">
            <ListRow to="/settings/admin/broadcast" search={{ to: user.id }} title="Send notification" icon={Bell} />
            {!user.isSuperAdmin && (
              <ListRow title={user.leftOutOfStats ? "Count in stats" : "Leave out of stats"} icon={ChartColumn} onClick={async () => apply(await actions.toggleLeftOutOfStats(user))} />
            )}
            {canToggleBan(user) && (
              <ListRow title={user.isBanned ? "Unban user" : "Ban user"} icon={UserRoundX} destructive={!user.isBanned} onClick={async () => apply(await actions.toggleBan(user))} />
            )}
            {canToggleAdmin && (
              <ListRow title={user.isAdmin ? "Revoke admin" : "Grant admin"} icon={ShieldHalf} destructive={user.isAdmin} onClick={async () => apply(await actions.toggleAdmin(user))} />
            )}
          </ListSection>

          {canImpersonate && <ImpersonateForm user={user} />}

          <ListSection header="Related">
            <ListRow to="/settings/admin/shares" search={{ q: user.id }} title="Shares" icon={Share2} iconClassName="text-success" />
            <ListRow to="/settings/admin/audit" search={{ user: user.id }} title="Audit history" icon={ListChecks} iconClassName="text-text-2" />
          </ListSection>
        </div>

        {/* Placeholders the size of the usage sections hold their place until both answers are in. */}
        <Swap id={stats.loading || wage.loading ? "loading" : "loaded"}>
          <Present>
            {stats.loading || wage.loading ? (
              <LoadingFacts groups={[8, 3, 3]} />
            ) : (
              <>
                {stats.data && <UserStatsSections stats={stats.data} />}
                {wage.data && <WageSetupSections setup={wage.data} />}
              </>
            )}
          </Present>
        </Swap>
      </div>
    </div>
  );
}

/** The role and ban badges, which come and go as a ban or admin change lands. */
function LiveBadges({ user }: { user: Pick<AdminUser, "isSuperAdmin" | "isAdmin" | "isBanned" | "leftOutOfStats"> }) {
  const role = user.isSuperAdmin ? <Badge tone="purple">Superadmin</Badge> : user.isAdmin ? <Badge tone="brand">Admin</Badge> : null;
  const badges = [
    role && { key: "role", badge: role },
    user.isBanned && { key: "banned", badge: <Badge tone="danger">Banned</Badge> },
    user.leftOutOfStats && { key: "left-out", badge: <Badge>Not in stats</Badge> },
  ].filter((b) => !!b);
  const pop = usePop(0.8);
  const reduce = useReducedMotion();
  return (
    <AnimatePresence initial={false} mode="popLayout">
      {badges.map(({ key, badge }) => (
        <motion.span
          key={key}
          layout={!reduce}
          className="inline-flex"
          {...pop}
          animate={{ ...pop.animate, transition: { ...pop.animate.transition, layout: spring.page } }}
        >
          {badge}
        </motion.span>
      ))}
    </AnimatePresence>
  );
}

/** Impersonation: a reason of at least 5 characters, then the app runs as this user until the session ends. */
function ImpersonateForm({ user }: { user: AdminUser }) {
  const start = useMutation(api.impersonation.start);
  const navigate = useNavigate();
  const [reason, setReason] = useState("");
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = reason.trim();

  const submit = async () => {
    setStarting(true);
    setError(null);
    markBannerChange({ kind: "start" });
    try {
      await start({ target_user_id: user.id, reason: trimmed });
      // The admin screens hide because the app now runs as the target; go to its Home.
      void navigate({ to: "/", replace: true });
    } catch (e) {
      markBannerChange(null);
      setError(adminError(e));
      setStarting(false);
    }
  };

  return (
    <ListSection header="Impersonate" footer="Signs you in as this user until you end the session. The reason (5+ characters) goes in the audit log.">
      <div>
        <textarea
          aria-label="Reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          placeholder="Reason"
          className="block min-h-12 w-full resize-y bg-transparent px-4 py-3 text-body wrap-anywhere text-text transition-colors placeholder:text-text-3 hover:bg-surface-2/50 focus-visible:-outline-offset-2"
        />
        <ErrorNote message={error} className="px-3 pb-3" />
      </div>
      <ListRow
        title="Impersonate"
        icon={UserRoundCog}
        disabled={starting || trimmed.length < MIN_REASON}
        onClick={() => void submit()}
        // The spinner's slot is always there, so the row doesn't shift when it starts.
        trailing={<span className="grid size-5 shrink-0 place-items-center">{starting && <Spinner />}</span>}
      />
    </ListSection>
  );
}
