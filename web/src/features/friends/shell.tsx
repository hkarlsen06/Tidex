import { lazy, Suspense } from "react";

// What the app shell needs from friends, kept light: the screens load with their routes.

const PendingInvite = lazy(() => import("./PendingInvite").then((m) => ({ default: m.PendingInvite })));
const ShareNotices = lazy(() => import("./ShareNotices").then((m) => ({ default: m.ShareNotices })));

/** The invite a link left behind, and toasts for new shares and shifts, on any tab. */
export function FriendsShell() {
  return (
    <Suspense fallback={null}>
      <PendingInvite />
      <ShareNotices />
    </Suspense>
  );
}
