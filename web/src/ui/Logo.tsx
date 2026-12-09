import { cn } from "./cn";

/** The app icon, as on the iOS launch and auth screens. */
export function Logo({ size = 56, className }: { size?: number; className?: string }) {
  return <img src="/favicon.svg" alt="" width={size} height={size} className={cn("shrink-0 rounded-[22%]", className)} />;
}

/**
 * The Tidex mark without the icon's tile, as Home's header shows it on iOS (the TidexLogo asset):
 * brand blue, white in the dark theme. The images carry the asset's own margins.
 */
export function LogoMark({ height = 32, className }: { height?: number; className?: string }) {
  const width = Math.round((height * 420) / 282);
  return (
    <>
      <img src="/brand/tidex-mark.png" alt="" width={width} height={height} className={cn("shrink-0 dark:hidden", className)} />
      <img src="/brand/tidex-mark-dark.png" alt="" width={width} height={height} className={cn("hidden shrink-0 dark:block", className)} />
    </>
  );
}
