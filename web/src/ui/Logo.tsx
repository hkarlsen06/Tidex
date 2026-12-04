import { cn } from "./cn";

/** The app icon, as on the iOS launch and auth screens. */
export function Logo({ size = 56, className }: { size?: number; className?: string }) {
  return <img src="/favicon.svg" alt="" width={size} height={size} className={cn("shrink-0 rounded-[22%]", className)} />;
}
