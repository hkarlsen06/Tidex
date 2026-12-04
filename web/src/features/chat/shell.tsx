import { lazy, Suspense } from "react";

// What the app shell needs from chat, kept light: the thread screens load with their routes.

export { useUnreadThreadCount } from "./inbox";

const Notifications = lazy(() => import("./ChatNotifications").then((m) => ({ default: m.ChatNotifications })));

/** New-message and typing toasts for chats that aren't on screen. */
export function ChatNotifications() {
  return (
    <Suspense fallback={null}>
      <Notifications />
    </Suspense>
  );
}
