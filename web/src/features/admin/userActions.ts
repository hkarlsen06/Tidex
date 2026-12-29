import { api } from "@convex/_generated/api";
import { useMutation } from "convex/react";
import { confirm } from "@/ui/Confirm";
import { toast } from "@/ui/Toast";
import { type AdminUser, adminError, ensureSuccess, userDisplayName } from "./api";

/** The server refuses to ban admins, so only unbanning them is offered. */
export const canToggleBan = (user: Pick<AdminUser, "isSuperAdmin" | "isAdmin" | "isBanned">) =>
  !user.isSuperAdmin && (!user.isAdmin || user.isBanned);

/** Ban and admin changes with the same confirmations as AdminUserDetailView. Each resolves to the updated user, or null. */
export function useUserActions() {
  const setBanned = useMutation(api.admin.setBanned);
  const setAdmin = useMutation(api.admin.setAdmin);
  const setLeftOut = useMutation(api.admin.setLeftOutOfStats);

  async function run(work: () => Promise<void>, update: (user: AdminUser) => AdminUser, user: AdminUser) {
    try {
      await work();
      return update(user);
    } catch (error) {
      toast.error(adminError(error));
      return null;
    }
  }

  return {
    async toggleBan(user: AdminUser): Promise<AdminUser | null> {
      const name = userDisplayName(user);
      const ok = await confirm({
        title: user.isBanned ? `Unban ${name}?` : `Ban ${name}?`,
        message: user.isBanned ? "They can sign in again." : "They are signed out and can't sign in.",
        confirmLabel: user.isBanned ? "Unban" : "Ban",
        destructive: !user.isBanned,
      });
      if (!ok) return null;
      return run(() => ensureSuccess(setBanned({ target_user_id: user.id, ban: !user.isBanned })), (u) => ({ ...u, isBanned: !u.isBanned }), user);
    },
    /** No confirmation: it only changes what the stats count, and the same row undoes it. */
    toggleLeftOutOfStats: (user: AdminUser): Promise<AdminUser | null> =>
      run(() => ensureSuccess(setLeftOut({ target_user_id: user.id, left_out: !user.leftOutOfStats })), (u) => ({ ...u, leftOutOfStats: !u.leftOutOfStats }), user),
    async toggleAdmin(user: AdminUser): Promise<AdminUser | null> {
      const name = userDisplayName(user);
      const ok = await confirm({
        title: user.isAdmin ? `Revoke admin from ${name}?` : `Make ${name} an admin?`,
        confirmLabel: user.isAdmin ? "Revoke admin" : "Grant admin",
        destructive: user.isAdmin,
      });
      if (!ok) return null;
      return run(() => ensureSuccess(setAdmin({ target_user_id: user.id, grant: !user.isAdmin })), (u) => ({ ...u, isAdmin: !u.isAdmin }), user);
    },
  };
}
