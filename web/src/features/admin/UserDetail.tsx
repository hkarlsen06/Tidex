import { api } from "@convex/_generated/api";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { Bell, Calendar, Clock, MessagesSquare, ShieldCheck, UserRoundCog, UserRoundX } from "lucide-react";
import { useState } from "react";
import { useViewer } from "@/data/viewer";
import { Avatar } from "@/ui/Avatar";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { type AdminUser, SUPERADMIN_USER_ID, adminError, dayText, relativeTime, useRead, userDisplayName } from "./api";
import { BackButton, ErrorNote, Fact, FactGroup, StatTile, TileRow, UserBadges } from "./components";
import { UserStatsSections, WageSetupSections } from "./UserSections";
import { canToggleBan, useUserActions } from "./userActions";

const MIN_REASON = 5;

/** AdminUserDetailView: who they are, how they use the app, their pay setup, and what an admin can do. */
export function UserDetail({ user: initial, onChange, onBack }: { user: AdminUser; onChange: (user: AdminUser) => void; onBack: () => void }) {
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
      <BackButton onClick={onBack}>Users</BackButton>
      <header className="mb-5 flex flex-col items-center gap-2 text-center sm:flex-row sm:items-center sm:gap-4 sm:text-start">
        <Avatar src={user.avatarUrl} name={name} size={64} decorative />
        <div className="min-w-0">
          <h2 className="text-title font-bold tracking-tight break-words text-text">{name}</h2>
          <div className="mt-1 flex flex-wrap justify-center gap-1.5 sm:justify-start">
            <UserBadges user={user} />
          </div>
        </div>
      </header>

      <TileRow>
        <StatTile label="Shifts" value={stats.data?.shiftCount} icon={Calendar} />
        <StatTile label="Last 30 days" value={stats.data?.shiftsLast30Days} icon={Clock} tint="text-success" />
        <StatTile label="Messages" value={stats.data?.messagesSent} icon={MessagesSquare} tint="text-purple" />
      </TileRow>
      {(stats.error !== undefined || wage.error !== undefined) && <ErrorNote message={adminError(stats.error ?? wage.error)} />}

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

          <section className="mb-6">
            <h2 className="mb-1.5 px-4 text-footnote font-medium text-text-2 uppercase">Actions</h2>
            <div className="flex flex-col rounded-lg bg-surface p-2">
              <Link to="/settings/admin/broadcast" search={{ to: user.id }} className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-callout font-semibold text-link hover:underline">
                <Bell className="size-5" aria-hidden /> Send notification
              </Link>
              {canToggleBan(user) && (
                <Button variant="plain" className={cn("justify-start", !user.isBanned && "text-danger")} onClick={async () => apply(await actions.toggleBan(user))}>
                  <UserRoundX className="size-5" aria-hidden /> {user.isBanned ? "Unban user" : "Ban user"}
                </Button>
              )}
              {canToggleAdmin && (
                <Button variant="plain" className={cn("justify-start", user.isAdmin && "text-danger")} onClick={async () => apply(await actions.toggleAdmin(user))}>
                  <ShieldCheck className="size-5" aria-hidden /> {user.isAdmin ? "Revoke admin" : "Grant admin"}
                </Button>
              )}
            </div>
          </section>

          {canImpersonate && <ImpersonateForm user={user} />}

          <section className="mb-6">
            <h2 className="mb-1.5 px-4 text-footnote font-medium text-text-2 uppercase">Related</h2>
            <div className="flex flex-col rounded-lg bg-surface p-2">
              <Link to="/settings/admin/shares" search={{ q: user.id }} className="inline-flex min-h-11 items-center rounded-full px-3 text-callout font-semibold text-link hover:underline">
                Shares
              </Link>
              <Link to="/settings/admin/audit" search={{ user: user.id }} className="inline-flex min-h-11 items-center rounded-full px-3 text-callout font-semibold text-link hover:underline">
                Audit history
              </Link>
            </div>
          </section>
        </div>

        <div>
          {stats.data && <UserStatsSections stats={stats.data} />}
          {wage.data && <WageSetupSections setup={wage.data} />}
        </div>
      </div>
    </div>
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
    try {
      await start({ target_user_id: user.id, reason: trimmed });
      // The admin screens hide because the app now runs as the target; go to its Home.
      void navigate({ to: "/", replace: true });
    } catch (e) {
      setError(adminError(e));
      setStarting(false);
    }
  };

  return (
    <section className="mb-6">
      <h2 className="mb-1.5 px-4 text-footnote font-medium text-text-2 uppercase">Impersonate</h2>
      <form
        className="rounded-lg bg-surface p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (trimmed.length >= MIN_REASON) void submit();
        }}
      >
        <label htmlFor="impersonation-reason" className="sr-only">
          Reason
        </label>
        <textarea
          id="impersonation-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          placeholder="Reason"
          className="w-full resize-y rounded-lg border border-border bg-surface-2 px-4 py-3 text-body text-text outline-none placeholder:text-text-3 focus:border-brand"
        />
        {error && (
          <p role="alert" className="mt-2 text-footnote text-danger">
            {error}
          </p>
        )}
        <Button type="submit" className="mt-3" block loading={starting} disabled={trimmed.length < MIN_REASON}>
          <UserRoundCog className="size-5" aria-hidden /> Impersonate
        </Button>
      </form>
      <p className="mt-1.5 px-4 text-footnote text-text-3">Signs you in as this user until you end the session. The reason (5+ characters) goes in the audit log.</p>
    </section>
  );
}
