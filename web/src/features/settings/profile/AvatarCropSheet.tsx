import { useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import { Button } from "@/ui/Button";
import { Sheet } from "@/ui/Sheet";
import { type Crop, CROP_VIEW, clampCrop, drawCrop } from "./avatarImage";

/** ProfileImageCropSheet: move and scale the picture under a square viewport. */
export function AvatarCropSheet({
  image,
  busy,
  onCancel,
  onConfirm,
}: {
  image: ImageBitmap | null;
  busy: boolean;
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
      {image && <CropEditor image={image} busy={busy} onCancel={onCancel} onConfirm={onConfirm} />}
    </Sheet>
  );
}

function CropEditor({
  image,
  busy,
  onCancel,
  onConfirm,
}: {
  image: ImageBitmap;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (crop: Crop) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; origin: Crop } | null>(null);
  const [crop, setCrop] = useState<Crop>({ zoom: 1, x: 0, y: 0 });

  useEffect(() => {
    if (canvas.current) drawCrop(canvas.current, image, crop);
  }, [image, crop]);

  const move = (event: React.PointerEvent) => {
    const start = drag.current;
    if (!start) return;
    setCrop(clampCrop({ ...start.origin, x: start.origin.x + event.clientX - start.x, y: start.origin.y + event.clientY - start.y }, image.width, image.height));
  };

  return (
    <div className="flex flex-col items-center gap-4 pt-2">
      <canvas
        ref={canvas}
        width={CROP_VIEW * 2}
        height={CROP_VIEW * 2}
        style={{ width: CROP_VIEW, height: CROP_VIEW }}
        className="max-w-full touch-none cursor-grab rounded-full bg-surface-2 active:cursor-grabbing"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, y: event.clientY, origin: crop };
        }}
        onPointerMove={move}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      />
      <label className="flex w-full max-w-[280px] items-center gap-3 text-subheadline text-text-2">
        {t("web.settings.avatar.zoom")}
        <input
          type="range"
          min={1}
          max={4}
          step={0.01}
          value={crop.zoom}
          onChange={(event) => setCrop((c) => clampCrop({ ...c, zoom: Number(event.target.value) }, image.width, image.height))}
          className="min-h-11 flex-1 accent-brand"
        />
      </label>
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
