import { type ReactNode, useLayoutEffect, useRef } from "react";

/**
 * The controls that float above the tab bar, as MonthPickerControls does on iOS. They sit
 * `--dock-gap` over it on every tab, and the dock publishes its height as `--dock-h` so a page
 * can keep its end clear (`pb-dock`). Below 768 px it spans the tab bar's own edges. From 768 px the
 * sidebar takes the left column.
 */
export function BottomDock({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const dock = ref.current;
    if (!dock) return;
    const root = document.documentElement;
    const publish = () => root.style.setProperty("--dock-h", `${dock.offsetHeight}px`);
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(dock);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--dock-h");
    };
  }, []);
  return (
    <div data-dock className="pointer-events-none fixed inset-x-0 bottom-[var(--dock-bottom)] z-30 flex justify-center max-md:inset-x-[var(--tab-bar-inset)] max-md:mx-auto max-md:max-w-[var(--tab-bar-max-w)] md:start-60 md:px-6 lg:start-66">
      <div ref={ref} className="pointer-events-auto flex w-full flex-col gap-2 md:max-w-md">
        {children}
      </div>
    </div>
  );
}
