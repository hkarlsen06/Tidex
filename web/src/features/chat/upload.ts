import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useMutation } from "convex/react";
import { useCallback } from "react";
import { newId } from "@/data/ids";
import { useViewer } from "@/data/viewer";
import type { EncodedImage } from "./images";

/** One image as messages:send takes it. */
export type SendAttachment = {
  attachment_id: string;
  storage_id: Id<"_storage">;
  mime_type: string;
  byte_size: number;
  width: number;
  height: number;
};

/** A failed upload whose cause is the file or the thread, so a retry would fail the same way. */
export class UploadRejected extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

/**
 * Uploads an encoded image to the thread: an upload URL with its intent, the POST, then
 * attachments:record, which checks the file as POST /attachments does on iOS.
 */
export function useUploadImage() {
  const viewer = useViewer();
  const generateUploadUrl = useMutation(api.attachments.generateUploadUrl);
  const record = useMutation(api.attachments.record);

  return useCallback(
    async (threadId: string, image: EncodedImage): Promise<SendAttachment> => {
      const { upload_url, intent_id } = await generateUploadUrl({ expected_user_id: viewer.id, thread_id: threadId });
      const response = await fetch(upload_url, {
        method: "POST",
        headers: { "Content-Type": image.mimeType },
        body: image.blob,
      });
      if (!response.ok) throw new Error(`upload failed: ${response.status}`);
      const { storageId } = (await response.json()) as { storageId: Id<"_storage"> };
      const recorded = await record({ expected_user_id: viewer.id, intent_id, storage_id: storageId });
      if ("error" in recorded) throw new UploadRejected(recorded.error);
      return {
        attachment_id: newId(),
        storage_id: recorded.storageId,
        mime_type: recorded.mime_type,
        byte_size: recorded.byte_size,
        width: image.width,
        height: image.height,
      };
    },
    [generateUploadUrl, record, viewer.id],
  );
}
