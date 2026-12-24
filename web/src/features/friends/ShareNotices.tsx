import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { useNotificationPreferences } from "@/data/reads";
import { useViewer } from "@/data/viewer";
import { useWorkerMessages } from "@/features/push";
import { t } from "@/i18n";
import { toast } from "@/ui/Toast";
import { useBootstrapArgs, useFriendsBootstrap } from "./data";
import { displayName, type PreviewPayload } from "./model";
import { createShiftNotices, shareChange, type ShareSnapshot } from "./shiftNotices";

type Shift = PreviewPayload["shifts"][number];

/** A friend who starts sharing again within this long is the same news, whether a push or the live list brings it first. */
const SAME_START_MS = 3 * 60_000;
const ownerOfUrl = (url: string) => /^\/friends\/([^/?#]+)/.exec(url)?.[1] ?? null;

/** Records that the friend started sharing and says whether it is news. */
function firstStart(startedAt: Map<string, number>, friendId: string) {
  const now = Date.now();
  if (now - (startedAt.get(friendId) ?? 0) < SAME_START_MS) return false;
  startedAt.set(friendId, now);
  return true;
}

/**
 * The in-app side of the share_started and shared_shift_added pushes, which a browser tab
 * can't receive: when the live friend list gains a sharer or a sharer's shifts grow, a toast
 * names them and opens their calendar. Muted and hidden sharers stay quiet, as does anyone
 * whose page is already open, and the first load only records what is there. The live list
 * only holds a month either side of today, so a push the worker hands over while the app is
 * open covers shifts further out.
 */
export function ShareNotices() {
  const viewer = useViewer();
  const bootstrap = useFriendsBootstrap();
  const { preview_start_date: from, preview_end_date: to } = useBootstrapArgs();
  const prefs = useNotificationPreferences();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const seen = useRef<ShareSnapshot<Shift> | null>(null);
  const startedAt = useRef(new Map<string, number>());
  const shiftNotices = useRef(createShiftNotices());
  const enabled = prefs?.shared_shifts_enabled ?? true;
  const live = useRef({ enabled, pathname });
  live.current = { enabled, pathname };

  useWorkerMessages((message) => {
    if (message.type !== "push") return false;
    const { type, title, body, url, shiftIds } = message.push;
    const owner = ownerOfUrl(url);
    if (owner === null || !(type === "share_started" || type.startsWith("shared_shift_"))) return false;
    if (!live.current.enabled || live.current.pathname.startsWith(`/friends/${owner}`)) return true;
    const news = type === "share_started" ? firstStart(startedAt.current, owner) : shiftNotices.current.push(owner, shiftIds ?? []);
    if (news) toast.info(title, { description: body, action: { label: t("tabs.shifts"), onAction: () => void navigate({ href: url }) } });
    return true;
  });

  useEffect(() => {
    if (!bootstrap || viewer.is_impersonating) return;
    const payloads = new Map(bootstrap.previewPayloads.map((p) => [p.sharer_id, p]));
    const current = new Map<string, Map<string, Shift>>();
    for (const friend of bootstrap.friends) {
      if (!friend.sharesWithMe) continue;
      current.set(friend.id, new Map(payloads.get(friend.id)?.shifts.map((s) => [s.id, s])));
    }
    const before = seen.current;
    seen.current = { from, to, shifts: current, blocked: new Set(bootstrap.blockedFriends.map((f) => f.id)) };
    if (!before || !live.current.enabled) return;

    for (const friend of bootstrap.friends) {
      const now = current.get(friend.id);
      if (!now || friend.sharesWithMe?.hidden || friend.sharesWithMe?.notificationFrequency === "muted" || friend.sharesWithMe?.ownerMuted) continue;
      const onPage = live.current.pathname.startsWith(`/friends/${friend.id}`);
      const open = () => void navigate({ to: "/friends/$friendId", params: { friendId: friend.id } });
      const change = shareChange(before, friend.id, now);
      if (change === "started") {
        if (!onPage && firstStart(startedAt.current, friend.id)) {
          toast.info(t("web.friends.notice.shareStarted", displayName(friend)), { action: { label: t("tabs.shifts"), onAction: open } });
        }
        continue;
      }
      // Recorded on the friend's page too, where the person sees the new shifts, so the push stays quiet.
      const added = shiftNotices.current.live(friend.id, change).length;
      if (added > 0 && !onPage) {
        toast.info(displayName(friend), {
          description: added === 1 ? t("web.friends.notice.shiftAdded") : t("web.friends.notice.shiftsAdded", added),
          action: { label: t("tabs.shifts"), onAction: open },
        });
      }
    }
  }, [bootstrap, from, to, navigate, viewer.is_impersonating]);

  return null;
}
