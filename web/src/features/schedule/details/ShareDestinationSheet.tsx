import { ImageUp, MessageCircle } from "lucide-react";
import { t } from "@/i18n";
import { Sheet } from "@/ui";

const rowClass = "flex min-h-14 w-full items-center gap-3 rounded-lg bg-surface px-5 py-3 text-start hover:bg-surface-2/60";

/** ShareDestinationSheet: where a shift or a month goes, into a friend chat or out as an image. */
export function ShareDestinationSheet({
  open,
  onOpenChange,
  title,
  onSendToChat,
  onShareAsImage,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  onSendToChat: () => void;
  onShareAsImage: () => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} size="sm" title={title}>
      <div className="flex flex-col gap-3 pb-2" data-testid="share-destination">
        <button type="button" className={rowClass} onClick={onSendToChat}>
          <MessageCircle className="size-6 shrink-0 text-text-2" aria-hidden />
          <span className="flex-1 text-body font-medium text-text">{t("friends.chat.send_to_chat")}</span>
        </button>
        <button type="button" className={rowClass} onClick={onShareAsImage}>
          <ImageUp className="size-6 shrink-0 text-text-2" aria-hidden />
          <span className="flex-1 text-body font-medium text-text">{t("shifts.share_as_image")}</span>
        </button>
      </div>
    </Sheet>
  );
}
