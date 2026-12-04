import { useEffect, useRef } from "react";
import type { TabId } from "./tabs";

/** MainTabView's `tabReselected`: the shell announces a tap on the tab that is already open. */
type Listener = (tab: TabId) => void;
const listeners = new Set<Listener>();

export const tabReselect = {
  emit(tab: TabId) {
    for (const listener of listeners) listener(tab);
  },
  subscribe(listener: Listener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

/** Runs `handler` when the person taps `tab` again while its screen is showing. */
export function useTabReselect(tab: TabId, handler: () => void) {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(
    () =>
      tabReselect.subscribe((id) => {
        if (id === tab) latest.current();
      }),
    [tab],
  );
}
