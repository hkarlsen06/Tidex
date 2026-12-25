import { useClerk } from "@clerk/react";
import { api } from "@convex/_generated/api";
import { isObjectionable } from "@convex/lib/shared/objectionable";
import { useAction, useMutation } from "convex/react";
import { useCallback } from "react";
import { errorMessage } from "@/data/errors";
import { t } from "@/i18n";
import { isValidUsername, normalizeUsername } from "../username";

/** The saves behind the Name and Username rows. Each resolves to an error message, or null when saved. */
export function useProfileSaves() {
  const clerk = useClerk();
  const syncFromClerk = useAction(api.users.syncFromClerk);
  const setUsername = useMutation(api.sharing.setMyUsername);

  const saveName = useCallback(
    async (value: string, current: string): Promise<string | null> => {
      const name = value.trim();
      if (name === current) return null;
      if (isObjectionable(name)) return t("profile.errors.nameSafetyFilter");
      try {
        // Friends read the name from Clerk; the users row follows through the sync action.
        const split = name.indexOf(" ");
        const firstName = split === -1 ? name : name.slice(0, split);
        const lastName = split === -1 ? "" : name.slice(split + 1).trim();
        await clerk.user?.update({ firstName, lastName });
        await syncFromClerk({});
        await clerk.session?.getToken({ skipCache: true }).catch(() => null);
        return null;
      } catch (error) {
        return errorMessage(error, "profile.errors.saveFailed");
      }
    },
    [clerk, syncFromClerk],
  );

  const saveUsername = useCallback(
    async (value: string, current: string): Promise<string | null> => {
      const username = normalizeUsername(value);
      if (username === current) return null;
      if (!isValidUsername(username)) return t("profile.errors.usernameInvalid");
      if (isObjectionable(username)) return t("profile.errors.nameSafetyFilter");
      try {
        await setUsername({ username });
        return null;
      } catch (error) {
        return errorMessage(error, "profile.errors.usernameSaveFailed");
      }
    },
    [setUsername],
  );

  return { saveName, saveUsername };
}
