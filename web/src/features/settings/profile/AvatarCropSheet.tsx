import { useId, useLayoutEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import { Button } from "@/ui/Button";
import { Sheet } from "@/ui/Sheet";
import { Slider } from "@/ui/Slider";
import { type Crop, CROP_VIEW, clampCrop, drawCrop } from "./avatarImage";

/** ProfileImageCropSheet: move and scale the picture under a square viewport. */
export function AvatarCropSheet({
  image,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  image: ImageBitmap | null;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (crop: Crop) => void;
}) {
  return (
    <Sheet
      open={image !== null}
      onOpenChange={(open) => !open && !busy && onCancel()}
      title={t("profile.imageCrop.title")}
      dismissible={!busy}
      size="sm"
      hideClose
    >
      {image && <CropEditor image={image} busy={busy} error={error} onCancel={onCancel} onConfirm={onConfirm} />}
    </Sheet>
  );
}

function CropEditor({
  image,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  image: ImageBitmap;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (crop: Crop) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const hint = useId();
  const drag = useRef<{ pointerId: number; x: number; y: number; scale: number; origin: Crop } | null>(null);
  const [crop, setCrop] = useState<Crop>({ zoom: 1, x: 0, y: 0 });

  useLayoutEffect(() => {
    if (canvas.current) drawCrop(canvas.current, image, crop);
  }, [image, crop]);

  const move = (from: Crop, dx: number, dy: number) => {
    setCrop(clampCrop({ ...from, x: from.x + dx, y: from.y + dy }, image.width, image.height));
  };

  return (
    <div className="flex flex-col items-center gap-4 pt-2">
      <canvas
        ref={canvas}
        width={CROP_VIEW * 2}
        height={CROP_VIEW * 2}
        style={{ width: CROP_VIEW }}
        className="aspect-square h-auto max-w-full touch-none cursor-grab rounded-full bg-surface-2 shadow-subtle active:cursor-grabbing aria-busy:cursor-wait"
        tabIndex={busy ? -1 : 0}
        role="img"
        aria-busy={busy || undefined}
        aria-label={t("profile.personalInfo.profilePicture")}
        aria-describedby={hint}
        aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
        onKeyDown={(event) => {
          if (busy || event.altKey || event.metaKey || event.ctrlKey) return;
          const dx = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
          const dy = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
          if (!dx && !dy) return;
          event.preventDefault();
          const step = event.shiftKey ? 10 : 1;
          move(crop, dx * step, dy * step);
        }}
        onPointerDown={(event) => {
          if (busy || !event.isPrimary || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, scale: CROP_VIEW / event.currentTarget.clientWidth, origin: crop };
        }}
        onPointerMove={(event) => {
          const start = drag.current;
          if (!busy && start?.pointerId === event.pointerId) {
            move(start.origin, (event.clientX - start.x) * start.scale, (event.clientY - start.y) * start.scale);
          }
        }}
        onLostPointerCapture={(event) => {
          if (drag.current?.pointerId === event.pointerId) drag.current = null;
        }}
      />
      <p id={hint} className="text-center text-footnote text-pretty text-text-2">{t("web.settings.avatar.move")}</p>
      <label className="flex w-full max-w-[280px] items-center gap-3 text-subheadline text-text-2">
        {t("web.settings.avatar.zoom")}
        <Slider
          min={1}
          max={4}
          step={0.01}
          value={crop.zoom}
          disabled={busy}
          onChange={(event) => setCrop((c) => clampCrop({ ...c, zoom: Number(event.target.value) }, image.width, image.height))}
          className="flex-1"
        />
      </label>
      {error && (
        <p className="text-center text-footnote text-danger" role="alert">
          {error}
        </p>
      )}
      <div className="flex w-full flex-col gap-2 pt-2">
        <Button block loading={busy} onClick={() => onConfirm(crop)}>
          {t("profile.imageCrop.confirm")}
        </Button>
        <Button variant="secondary" block disabled={busy} onClick={onCancel}>
          {t("common.cancel")}
        </Button>
      </div>
    </div>
  );
}
