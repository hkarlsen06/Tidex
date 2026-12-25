import type { Id } from "@convex/_generated/dataModel";
import { api } from "@convex/_generated/api";
import { useMutation } from "convex/react";
import { useState } from "react";
import { useSettingsWrites, useUserSettings } from "@/data/settings";
import { useViewer } from "@/data/viewer";
import { t } from "@/i18n";
import { type Crop, encodeAvatar } from "./avatarImage";

/**
 * Uploading and removing the profile picture. The picture goes to a Convex upload URL, then
 * `setProfilePicture` makes it the avatar; `userSettings:mine` then carries the new URL.
 */
export function useAvatarUpload() {
  const viewer = useViewer();
  const settings = useUserSettings();
  const writes = useSettingsWrites();
  const generateUrl = useMutation(api.userSettings.generateProfilePictureUploadUrl);
  const setPicture = useMutation(api.userSettings.setProfilePicture);
  const clearPicture = useMutation(api.userSettings.clearProfilePicture);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (failure: string, work: () => Promise<boolean>) => {
    setBusy(true);
    setError(null);
    try {
      const ok = await work();
      if (!ok) setError(failure);
      return ok;
    } catch {
      setError(failure);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const upload = (image: ImageBitmap, crop: Crop) =>
    run(t("profile.errors.uploadFailed"), async () => {
      const blob = await encodeAvatar(image, crop);
      if (!blob) return false;
      // The upload needs a settings row to point at; a new account may not have one yet.
      if (settings === null) {
        const created = await writes.update({});
        if (created.status !== "ok") return false;
      }
      const { upload_url, intent_id } = await generateUrl({ expected_user_id: viewer.id });
      const response = await fetch(upload_url, { method: "POST", headers: { "Content-Type": blob.type }, body: blob });
      if (!response.ok) return false;
      const { storageId } = (await response.json()) as { storageId: Id<"_storage"> };
      const result = await setPicture({ expected_user_id: viewer.id, intent_id, storage_id: storageId });
      return "url" in result;
    });

  const remove = () =>
    run(t("profile.errors.saveFailed"), async () => {
      await clearPicture({});
      return true;
    });

  return { busy, error, clearError: () => setError(null), upload, remove };
}
