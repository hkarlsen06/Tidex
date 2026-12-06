import { useLocation, useRouter } from "@tanstack/react-router";
import type { MouseEvent } from "react";

declare module "@tanstack/history" {
  interface HistoryState {
    /** On a screen the Friends list opened, so its Back goes back to the list. */
    fromFriendsList?: true;
  }
}

export const openedFromList = { fromFriendsList: true } as const;

/**
 * The Back link's click on a friend's chat or calendar. Opened from the Friends list, Back goes
 * back in history, so the list returns where it was scrolled, as a pop does on iOS. Opened any
 * other way, the link goes to the list.
 */
export function useBackToList() {
  const router = useRouter();
  const fromList = useLocation({ select: (location) => location.state.fromFriendsList === true });
  return (event: MouseEvent) => {
    if (!fromList) return;
    event.preventDefault();
    router.history.back();
  };
}
