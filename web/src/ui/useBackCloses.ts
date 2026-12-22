import { useEffect } from "react";

// Chromium only, and missing from TypeScript's DOM types.
type CloseWatcher = { onclose: (() => void) | null; destroy: () => void };
declare const window: Window & { CloseWatcher?: new () => CloseWatcher };

let openCount = 0;
let watcher: CloseWatcher | null = null;

function watch() {
  if (watcher || openCount === 0 || !window.CloseWatcher) return;
  watcher = new window.CloseWatcher();
  watcher.onclose = () => {
    watcher = null;
    // Escape already closes the topmost layer, a menu before the sheet under it, and leaves a sheet
    // that can't be dismissed alone.
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    // Something may still be open. The last one to close destroys this watcher.
    watch();
  };
}

/**
 * Android's Back button or gesture closes the open sheet or dialog, as in any Android app, instead
 * of leaving the page with the sheet's edits. A browser without CloseWatcher keeps its own Back.
 */
export function useBackCloses(open: boolean) {
  useEffect(() => {
    if (!open) return;
    openCount++;
    watch();
    return () => {
      openCount--;
      if (openCount > 0) return;
      watcher?.destroy();
      watcher = null;
    };
  }, [open]);
}
