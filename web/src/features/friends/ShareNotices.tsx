import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { useNotificationPreferences } from "@/data/reads";
import { useViewer } from "@/data/viewer";
import { onWorkerMessage } from "@/features/push";
import { t } from "@/i18n";
import { toast } from "@/ui/Toast";
import { useFriendsBootstrap } from "./data";
import { displayName } from "./model";

type Seen = { sharedAt: string; shiftIds: Set<string> };

/** The push that opens after the live list has toasted the same news for a friend is the same news. */
const SAME_NEWS_MS = 3 * 60_000;
const ownerOfUrl = (url: string) => /^\/friends\/([^/?#]+)/.exec(url)?.[1] ?? null;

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
  const prefs = useNotificationPreferences();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const seen = useRef<Map<string, Seen> | null>(null);
  const noticedAt = useRef(new Map<string, number>());
  const enabled = prefs?.shared_shifts_enabled ?? true;
  const live = useRef({ enabled, pathname });
  live.current = { enabled, pathname };

  useEffect(() => {
    if (viewer.is_impersonating) return;
    return onWorkerMessage((message) => {
      if (message.type !== "push") return;
      const { type, title, body, url } = message.push;
      const owner = ownerOfUrl(url);
      if (owner === null || !(type === "share_started" || type.startsWith("shared_shift_"))) return;
      if (!live.current.enabled || live.current.pathname.startsWith(`/friends/${owner}`)) return;
      if (Date.now() - (noticedAt.current.get(owner) ?? 0) < SAME_NEWS_MS) return;
      toast.info(title, { description: body, action: { label: t("tabs.shifts"), onAction: () => void navigate({ href: url }) } });
    });
  }, [navigate, viewer.is_impersonating]);

  useEffect(() => {
    if (!bootstrap || viewer.is_impersonating) return;
    const payloads = new Map(bootstrap.previewPayloads.map((p) => [p.sharer_id, p]));
    const current = new Map<string, Seen>();
    for (const friend of bootstrap.friends) {
      if (!friend.sharesWithMe) continue;
      current.set(friend.id, {
        sharedAt: friend.sharesWithMe.sharedAt,
        shiftIds: new Set(payloads.get(friend.id)?.shifts.map((s) => s.id)),
      });
    }
    const before = seen.current;
    seen.current = current;
    if (!before || !live.current.enabled) return;

    for (const friend of bootstrap.friends) {
      const now = current.get(friend.id);
      if (!now || friend.sharesWithMe?.hidden || friend.sharesWithMe?.notificationFrequency === "muted" || friend.sharesWithMe?.ownerMuted) continue;
      if (live.current.pathname.startsWith(`/friends/${friend.id}`)) continue;
      const open = () => void navigate({ to: "/friends/$friendId", params: { friendId: friend.id } });
      const earlier = before.get(friend.id);
      if (!earlier) {
        noticedAt.current.set(friend.id, Date.now());
        toast.info(t("web.friends.notice.shareStarted", displayName(friend)), { action: { label: t("tabs.shifts"), onAction: open } });
        continue;
      }
      const added = [...now.shiftIds].filter((id) => !earlier.shiftIds.has(id)).length;
      if (added > 0) {
        noticedAt.current.set(friend.id, Date.now());
        toast.info(displayName(friend), {
          description: added === 1 ? t("web.friends.notice.shiftAdded") : t("web.friends.notice.shiftsAdded", added),
          action: { label: t("tabs.shifts"), onAction: open },
        });
      }
    }
  }, [bootstrap, navigate, viewer.is_impersonating]);

  return null;
}
