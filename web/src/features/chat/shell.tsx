import { lazy, useEffect } from "react";
import { Optional } from "@/app/Optional";
import { useOptionalViewer } from "@/data/viewer";
import { clearAttachmentCache } from "./attachmentCache";
import { outbox } from "./outbox";
import { stagedSnapshots } from "./staged";

// What the app shell needs from chat, kept light: the thread screens load with their routes.

export { useUnreadThreadCount } from "./inbox";

const Notifications = lazy(() => import("./ChatNotifications").then((m) => ({ default: m.ChatNotifications })));

/** New-message and typing toasts for chats that aren't on screen. */
export function ChatNotifications() {
  const userId = useOptionalViewer()?.id ?? null;
  // Unsent messages and fetched images belong to the account that made them.
  useEffect(
    () => () => {
      outbox.clear();
      stagedSnapshots.reset();
      clearAttachmentCache();
    },
    [userId],
  );
  return (
    <Optional>
      <Notifications />
    </Optional>
  );
}
