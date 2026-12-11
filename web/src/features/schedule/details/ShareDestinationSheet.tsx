import { ImageUp, MessageCircle } from "lucide-react";
import { t } from "@/i18n";
import { Sheet } from "@/ui";
import { shareRow } from "./ShareImageSheet";

type Destinations = { onSendToChat: () => void; onShareAsImage: () => void };

/** ShareDestinationSheet's content: where a shift or a month goes, into a friend chat or out as an image. */
export function ShareDestinationOptions({ onSendToChat, onShareAsImage }: Destinations) {
  return (
    <div className="flex flex-col gap-3 pb-2" data-testid="share-destination">
      <button type="button" className={shareRow} onClick={onSendToChat}>
        <MessageCircle className="size-6 shrink-0 text-text-2" aria-hidden />
        <span className="flex-1 text-body font-medium text-text">{t("friends.chat.send_to_chat")}</span>
      </button>
      <button type="button" className={shareRow} onClick={onShareAsImage}>
        <ImageUp className="size-6 shrink-0 text-text-2" aria-hidden />
        <span className="flex-1 text-body font-medium text-text">{t("shifts.share_as_image")}</span>
      </button>
    </div>
  );
}

/** The destinations as a sheet of their own. */
export function ShareDestinationSheet({ open, onOpenChange, title, ...destinations }: Destinations & { open: boolean; onOpenChange: (open: boolean) => void; title: string }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} size="sm" title={title}>
      <ShareDestinationOptions {...destinations} />
    </Sheet>
  );
}
