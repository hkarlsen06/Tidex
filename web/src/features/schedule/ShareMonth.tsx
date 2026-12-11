import { useCallback, useState } from "react";
import { useViewer } from "@/data/viewer";
import { SendToChatSheet, StagingFailed } from "@/features/chat/SendToChatSheet";
import { encodeImage } from "@/features/chat/images";
import { stagedImages } from "@/features/chat/staged";
import { t } from "@/i18n";
import { Sheet } from "@/ui";
import { Swap } from "@/ui/Swap";
import { ShareDestinationOptions } from "./details/ShareDestinationSheet";
import { ShareImageOptions } from "./details/ShareImageSheet";
import { type MonthCardInput, renderMonthCard } from "./shareMonthCard";

type Panel = "destination" | "image" | "chat";

/**
 * The calendar's share flow (ScheduleView's share destination, CalendarShareOptionsSheet and
 * SendAttachmentToChatSheet): the month as an image, saved or shared, or staged in a friend's chat.
 * The chat copy shows earnings only to a friend the viewer shares them with, when it is staged and again when it is sent.
 * The destinations and the image options are one sheet whose content crossfades, so choosing doesn't swap sheets.
 */
export function ShareMonth({ open, onOpenChange, card }: { open: boolean; onOpenChange: (open: boolean) => void; card: MonthCardInput }) {
  const viewer = useViewer();
  const [panel, setPanel] = useState<Panel>("destination");
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    setPanel("destination");
  }
  const render = useCallback((includeEarnings: boolean) => renderMonthCard(card, includeEarnings), [card]);
  const close = () => onOpenChange(false);

  return (
    <>
      <Sheet open={open && panel !== "chat"} onOpenChange={(next) => !next && close()} size="sm" title={t("shifts.shareMonthTitle")}>
        <Swap id={panel === "image" ? "image" : "destination"} resize={false}>
          {panel === "image" ? (
            <ShareImageOptions
              title={t("shifts.shareMonthTitle")}
              filename={`tidex-month-${card.year}-${String(card.month).padStart(2, "0")}.png`}
              render={render}
              testId="share-month"
              onShared={close}
            />
          ) : (
            <ShareDestinationOptions onSendToChat={() => setPanel("chat")} onShareAsImage={() => setPanel("image")} />
          )}
        </Swap>
      </Sheet>
      <SendToChatSheet
        open={open && panel === "chat"}
        onOpenChange={(next) => !next && close()}
        onStaged={close}
        stage={async (recipient, threadId) => {
          const draw = async (includeEarnings: boolean) => encodeImage(await renderMonthCard(card, includeEarnings));
          const encoded = await draw(recipient.canSeeOwnerEarnings);
          if (!encoded) throw new StagingFailed("friends.chat.send_to_chat.prepare_image_failed");
          stagedImages.set(viewer.id, threadId, [
            {
              preview: URL.createObjectURL(encoded.blob),
              width: encoded.width,
              height: encoded.height,
              blob: encoded.blob,
              // The friend can lose sight of the pay before this is sent; the chat then sends it redrawn.
              ...(recipient.canSeeOwnerEarnings ? { withoutEarnings: () => draw(false).catch(() => null) } : {}),
            },
          ]);
        }}
      />
    </>
  );
}
