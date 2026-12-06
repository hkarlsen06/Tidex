import { useNavigate } from "@tanstack/react-router";
import { useCallback, useState } from "react";
import { errorCode } from "@/data/errors";
import { t } from "@/i18n";
import { toast } from "@/ui/Toast";
import type { openedFromList } from "./backToList";
import { useFriendWrites } from "./data";

/** The server refuses a direct thread for a pair that is blocked or shares nothing. */
export const isDirectThreadRefusal = (error: unknown) =>
  errorCode(error) === "direct_thread_not_allowed" || (error instanceof Error && /direct_thread_not_allowed|not allowed for this user pair/i.test(error.message));

/**
 * Opens the chat with a friend, making the thread if it isn't known yet. A refused pair
 * (blocked) stays quiet, as on iOS: the live friend list drops them. Any other failure says
 * the chat could not open.
 */
export function useOpenChat() {
  const writes = useFriendWrites();
  const navigate = useNavigate();
  const [opening, setOpening] = useState<string | null>(null);
  const open = useCallback(
    async (friendId: string, knownThreadId?: string | null, state?: typeof openedFromList) => {
      setOpening(friendId);
      try {
        const threadId = knownThreadId ?? (await writes.openDirectThread(friendId));
        await navigate({ to: "/friends/chat/$threadId", params: { threadId }, state });
      } catch (error) {
        if (!isDirectThreadRefusal(error)) toast.error(t("friends.chat.openFailed"));
      } finally {
        setOpening(null);
      }
    },
    [navigate, writes],
  );
  return { open, opening };
}
