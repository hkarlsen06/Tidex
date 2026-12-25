import { Avatar as Root, AvatarFallback, AvatarImage } from "@ui-sdk/react/avatar";
import { cn } from "./cn";

/** Initials from a display name: first letter of the first and last word. */
export function initials(name: string | null | undefined): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "";
  const first = [...words[0]][0] ?? "";
  const last = words.length > 1 ? ([...words[words.length - 1]][0] ?? "") : "";
  return (first + last).toLocaleUpperCase();
}

export function Avatar({
  src,
  name,
  fallback = initials(name),
  size = 40,
  decorative,
  className,
}: {
  src?: string | null;
  name?: string | null;
  /** Letters shown without a picture, when they differ from the name's initials. */
  fallback?: string;
  /** Diameter in px. */
  size?: number;
  /** Hidden from assistive tech when a label next to it already names the person. */
  decorative?: boolean;
  className?: string;
}) {
  return (
    <Root
      aria-hidden={decorative || undefined}
      className={cn("relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full bg-surface-2 text-text-2", className)}
      style={{ width: size, height: size, fontSize: Math.max(10, size * 0.38) }}
    >
      {src && <AvatarImage key={src} src={src} alt="" className="size-full animate-fade-in object-cover" referrerPolicy="no-referrer" />}
      {/* Drawn as generated content: initials inside a labelled link or button are a picture, not
          words a speech-input user would say to press it (2.5.3). */}
      <AvatarFallback delay={src ? 300 : undefined} data-initials={fallback} className="font-semibold before:content-[attr(data-initials)]" />
    </Root>
  );
}
