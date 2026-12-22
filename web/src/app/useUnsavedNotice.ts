import { useEffect, useState } from "react";
import { retryConnection, useQueuedWrites, useSyncState } from "@/data/connection";
import { t } from "@/i18n";
import { toast } from "@/ui/Toast";

const NOTICE_ID = "unsaved-writes";

/**
 * Says so when a change is waiting for a connection. Convex holds it in this tab and sends it on
 * reconnect, so until then the save button only spins, and closing the tab loses the change. The
 * notice is a toast because the sync pill sits under an open sheet, where most changes are made.
 * The browser also asks before the tab closes on a change that is still on its way.
 * Returns whether the notice is up.
 */
export function useUnsavedNotice(): boolean {
  const state = useSyncState();
  const queued = useQueuedWrites() > 0;
  const waiting = queued && (state === "offline" || state === "reconnecting");
  const unsaved = queued && state !== "synced";
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (!waiting) return;
    setShown(true);
    toast.warning(t("web.sync.unsaved.title"), {
      id: NOTICE_ID,
      description: t("web.sync.unsaved.message"),
      duration: Infinity,
      action: { label: t("common.retry"), onAction: retryConnection, dismiss: false },
      onDismiss: () => setShown(false),
    });
    return () => {
      toast.dismiss(NOTICE_ID);
      setShown(false);
    };
  }, [waiting]);

  useEffect(() => {
    if (!unsaved) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [unsaved]);

  return shown;
}
