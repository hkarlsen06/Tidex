import { ArrowRight, Banknote, Calendar, ChartColumn, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { useJobs, useWageSnapshots } from "@/data/reads";
import { useFriendsBootstrap } from "@/features/friends/data";
import { FriendCard } from "@/features/friends/FriendCard";
import { useFriendEntries } from "@/features/friends/list";
import { statusAt } from "@/features/friends/schedule";
import { AddJobSheet, JobPaySetupSheet } from "@/features/pay";
import { t } from "@/i18n";
import { buttonClass, cn } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { useNow } from "@/ui/useNow";
import { activeJobs, hasBaselineWage } from "./useHomeData";

/**
 * Up to three friends whose shared shift is running or next (HomeFriendsShifts), soonest first.
 * Nothing renders when no friend has one. Friends load after the page, so the section opens and
 * slides the page down rather than pushing it in one frame.
 */
function HomeFriendsShifts() {
  const now = useNow(30_000);
  const bootstrap = useFriendsBootstrap();
  const entries = useFriendEntries(bootstrap, now);
  const next = useMemo(() => {
    if (!entries) return [];
    const rank = { active: 0, upcoming: 1, past: 2 } as const;
    return entries
      .filter((e) => e.connection !== "userSharesOnly" && e.preview && statusAt(e.preview.interval, now) !== "past")
      .sort((a, b) => {
        const sa = rank[statusAt(a.preview!.interval, now)];
        const sb = rank[statusAt(b.preview!.interval, now)];
        return sa - sb || a.preview!.interval.start - b.preview!.interval.start;
      })
      .slice(0, 3);
  }, [entries, now]);
  return (
    <Collapse open={next.length > 0} gap={24}>
      <section className="flex flex-col gap-3">
        <h2 className="label-inset-card text-headline font-semibold text-text">{t("sharing.home.nextShifts")}</h2>
        <ul className="flex flex-col gap-3">
          {next.map((entry) => (
            <FriendCard key={entry.friend.id} entry={entry} now={now} selected={false} calendarOnly />
          ))}
        </ul>
      </section>
    </Collapse>
  );
}

const BENEFITS = [
  { Icon: Banknote, key: "settings.pay.setup.invite.benefitPay" },
  { Icon: Calendar, key: "settings.pay.setup.invite.benefitShifts" },
  { Icon: ChartColumn, key: "settings.pay.setup.invite.benefitStats" },
] as const;

/**
 * The page before the default job has a wage (WorkSetupRequiredPlaceholder): what a job
 * unlocks and a way to add one. Home adds friends' next shifts above it.
 */
export function WorkSetupPlaceholder({ friends = false }: { friends?: boolean }) {
  const jobs = useJobs();
  const snapshots = useWageSnapshots();
  const [open, setOpen] = useState(false);
  // WorkSetupStatusService.activeSetupJobId: the default active job (else the first) when it has no wage yet.
  const active = activeJobs(jobs ?? []);
  const candidate = active.find((j) => j.is_default) ?? active[0];
  const setupJobId = candidate && snapshots && !hasBaselineWage(candidate.id, snapshots) ? candidate.id : null;
  return (
    <div className="mx-auto flex w-full max-w-[500px] flex-col gap-6 px-6 pt-[clamp(2rem,12vh,5.5rem)] pb-24">
      {friends && <HomeFriendsShifts />}
      <ul className="flex flex-col gap-2 rounded-card bg-surface p-5">
        {BENEFITS.map(({ Icon, key }) => (
          <li key={key} className="flex items-center gap-3 py-1">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand/10 text-link">
              <Icon className="size-3.5" strokeWidth={2.5} aria-hidden />
            </span>
            <span className="text-footnote font-medium text-text">{t(key)}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-2 text-center">
        <h2 className="text-title3 font-semibold text-balance text-text">{t("settings.pay.setup.invite.title")}</h2>
        <p className="text-subheadline leading-relaxed text-text-2">{t("settings.pay.setup.invite.body")}</p>
      </div>
      <button type="button" onClick={() => setOpen(true)} className={cn(buttonClass("primary", { block: true }), "min-h-12 rounded-full")}>
        {t("settings.pay.setup.invite.cta")}
        <ArrowRight className="size-4 rtl:-scale-x-100" strokeWidth={2.5} aria-hidden />
      </button>
      {setupJobId ? (
        <JobPaySetupSheet jobId={setupJobId} open={open} onOpenChange={setOpen} onDone={() => setOpen(false)} />
      ) : (
        <AddJobSheet open={open} onOpenChange={setOpen} onDone={() => setOpen(false)} />
      )}
      <p className="flex items-center justify-center gap-1.5 text-footnote text-text-2">
        <Users className="size-4 shrink-0" aria-hidden />
        {t("settings.pay.setup.invite.friendsNote")}
      </p>
    </div>
  );
}
