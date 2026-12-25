/** The app icon, as on the iOS launch and auth screens. */
export function Logo({ size }: { size: number }) {
  return <img src="/favicon.svg" alt="" width={size} height={size} className="shrink-0 rounded-[22%]" />;
}

/**
 * The Tidex mark without the icon's tile, as Home's header shows it on iOS (the TidexLogo asset):
 * brand blue, white in the dark theme. The images carry the asset's own margins.
 */
export function LogoMark() {
  return (
    <>
      <img src="/brand/tidex-mark.png" alt="" width={48} height={32} className="shrink-0 dark:hidden" />
      <img src="/brand/tidex-mark-dark.png" alt="" width={48} height={32} className="hidden shrink-0 dark:block" />
    </>
  );
}
