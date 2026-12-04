import { Camera } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import { Avatar } from "@/ui/Avatar";
import { Button } from "@/ui/Button";
import { toast } from "@/ui/Toast";
import { Sheet } from "@/ui/Sheet";
import { AvatarCropSheet } from "./AvatarCropSheet";
import { useAvatarUpload } from "./useAvatarUpload";

/** ProfileAvatarButton: the 96 pt avatar with a camera badge. Tapping it picks, crops and uploads a photo. */
export function AvatarEditor({
  src,
  name,
  onError,
  disabled,
}: {
  src: string | null | undefined;
  name: string;
  onError: (message: string | null) => void;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const avatar = useAvatarUpload();
  const [actions, setActions] = useState(false);
  const [image, setImage] = useState<ImageBitmap | null>(null);

  const pick = () => {
    setActions(false);
    input.current?.click();
  };

  const loadFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      setImage(await createImageBitmap(file));
      onError(null);
    } catch {
      // A format the browser can't decode, such as HEIC outside Safari.
      onError(t("profile.errors.uploadFailed"));
    }
  };

  const close = () => {
    image?.close();
    setImage(null);
  };

  useEffect(() => onError(avatar.error), [avatar.error, onError]);

  return (
    <>
      <button
        type="button"
        disabled={avatar.busy || disabled}
        aria-label={t("profile.personalInfo.profilePicture")}
        onClick={() => (src ? setActions(true) : pick())}
        className="relative grid size-24 shrink-0 place-items-center rounded-full"
      >
        <Avatar src={src} name={name} size={96} decorative className={avatar.busy ? "opacity-60" : undefined} />
        <span className="absolute -end-0.5 -bottom-0.5 grid size-8 place-items-center rounded-full border-2 border-background bg-brand text-on-brand">
          <Camera className="size-4" aria-hidden />
        </span>
        {avatar.busy && <span className="absolute inset-0 grid place-items-center text-footnote font-medium text-text">{t("profile.personalInfo.uploadingImage")}</span>}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        data-testid="avatar-file"
        onChange={(event) => {
          void loadFile(event.target.files?.[0]);
          event.target.value = "";
        }}
      />

      <Sheet open={actions} onOpenChange={setActions} title={t("profile.personalInfo.profilePicture")} size="sm" hideClose>
        <div className="flex flex-col gap-2 pt-2">
          <Button block onClick={pick}>
            {t("profile.personalInfo.changeImage")}
          </Button>
          <Button
            variant="destructive"
            block
            onClick={() => {
              setActions(false);
              void avatar.remove().then((ok) => ok && toast.success(t("settings.accessibility.profilePictureUpdated")));
            }}
          >
            {t("profile.personalInfo.removeImage")}
          </Button>
          <Button variant="secondary" block onClick={() => setActions(false)}>
            {t("common.cancel")}
          </Button>
        </div>
      </Sheet>

      <AvatarCropSheet
        image={image}
        busy={avatar.busy}
        onCancel={close}
        onConfirm={(crop) =>
          void avatar.upload(image!, crop).then((ok) => {
            if (!ok) return;
            close();
            toast.success(t("settings.accessibility.profilePictureUpdated"));
          })
        }
      />
    </>
  );
}
