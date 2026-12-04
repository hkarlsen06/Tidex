import { t } from "@/i18n";
import { askForNotifications, canAskForNotifications } from "@/features/push";
import { toast } from "@/ui/Toast";
import { inviteLink } from "./model";

/**
 * Shares the viewer's invite link with the invite message, like FriendInvite.presentShareSheet:
 * the system share sheet where the browser has one, else the clipboard.
 */
export async function shareInvite(userId: string) {
  const link = inviteLink(userId);
  const text = `${t("sharing.invite.message")}\n${link}`;
  if (typeof navigator.share === "function" && navigator.canShare?.({ text }) !== false) {
    try {
      await navigator.share({ text });
      offerNotifications();
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
    }
  }
  await copyInvite(userId);
}

/** Copies the invite message and link, and says so. */
export async function copyInvite(userId: string) {
  const text = `${t("sharing.invite.message")}\n${inviteLink(userId)}`;
  try {
    await navigator.clipboard.writeText(text);
    toast.success(t("web.friends.inviteCopied"));
    // Copying counts as sending, as it does on iOS.
    askForNotifications();
  } catch {
    toast.error(t("common.error.generic"));
  }
}

/**
 * iOS asks for notification permission once the invite is sent. A browser shows its prompt only
 * during a tap, and the share sheet used up this one, so a toast asks for another.
 */
function offerNotifications() {
  if (!canAskForNotifications()) return;
  toast.info(t("web.friends.invite.notify"), { action: { label: t("notifications.permission.enable"), onAction: askForNotifications } });
}
