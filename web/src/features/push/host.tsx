import { useEffect, useEffectEvent } from "react";
import { useViewer } from "@/data/viewer";
import { onWorkerMessage, type WorkerListener } from "./serviceWorker";
import { usePushSubscription } from "./usePushSubscription";

let asker: (() => void) | null = null;

/**
 * Asks for notification permission, as iOS does after a friend action or a chat message. Call it
 * synchronously from the click, because a browser shows the prompt only then. Does nothing once
 * the user has answered or when push can't work here.
 */
export function askForNotifications() {
  asker?.();
}

/** Whether `askForNotifications` would show the browser's prompt. */
export function canAskForNotifications() {
  return asker !== null;
}

/** The app shell's one push subscription, which `askForNotifications` uses from anywhere in the app. */
export function PushHost() {
  const { askForReminders, canAsk } = usePushSubscription();
  useEffect(() => {
    if (!canAsk) return;
    asker = askForReminders;
    return () => {
      if (asker === askForReminders) asker = null;
    };
  }, [askForReminders, canAsk]);
  return null;
}

/**
 * Hands `listener` the pushes the worker offers while the app is in front, and Mark as read
 * from a notification. What the listener takes stays with this tab; anything else the worker
 * shows, or for Mark as read, opens the chat. The browser's pushes are its owner's, so an admin
 * who impersonates takes none of them.
 */
export function useWorkerMessages(listener: WorkerListener) {
  const impersonating = useViewer().is_impersonating;
  const onMessage = useEffectEvent(listener);
  useEffect(() => {
    if (impersonating) return;
    return onWorkerMessage((message) => onMessage(message));
  }, [impersonating]);
}

/** Shows the unread count on the installed app's icon where the browser has the Badging API. */
export function useAppBadge(count: number) {
  const impersonating = useViewer().is_impersonating;
  const shown = impersonating ? 0 : count;
  useEffect(() => {
    if (!("setAppBadge" in navigator)) return;
    void (shown > 0 ? navigator.setAppBadge(shown) : navigator.clearAppBadge()).catch(() => {});
  }, [shown]);
  // Signing out leaves the next person no count.
  useEffect(
    () => () => {
      if ("clearAppBadge" in navigator) void navigator.clearAppBadge().catch(() => {});
    },
    [],
  );
}
