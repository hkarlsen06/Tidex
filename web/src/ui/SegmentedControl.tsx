import {
  SegmentedControl as Root,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import type { ReactNode } from "react";
import { cn } from "./cn";

export function SegmentedControl<T extends string>({
  value,
  onValueChange,
  options,
  "aria-label": ariaLabel,
  className,
}: {
  value: T;
  onValueChange: (value: T) => void;
  options: readonly { value: T; label: ReactNode }[];
  "aria-label": string;
  className?: string;
}) {
  return (
    <Root
      value={value}
      onValueChange={(next) => next !== null && onValueChange(next as T)}
      aria-label={ariaLabel}
      className={cn("relative isolate flex w-full min-w-0 items-stretch rounded-full border-0 bg-surface-2 p-0.5", className)}
    >
      {/* It slides by translate, which the compositor runs, and springs like the tab bar's highlight. */}
      <SegmentedControlIndicator className="absolute top-(--segmented-control-indicator-top) left-0 -z-10 h-(--segmented-control-indicator-height) w-(--segmented-control-indicator-width) translate-x-(--segmented-control-indicator-left) rounded-full border-0 bg-surface shadow-subtle [transition:translate_var(--spring-page),width_var(--spring-size)] not-data-visible:hidden data-[activation-direction=none]:transition-none" />
      {options.map((o) => (
        <SegmentedControlItem
          key={o.value}
          value={o.value}
          className="relative h-auto min-h-9 min-w-0 flex-1 rounded-full px-2 py-1 text-center text-subheadline font-medium whitespace-normal text-balance wrap-anywhere text-text-2 transition-[color,opacity,background-color] not-data-checked:hover:bg-text/5 not-data-checked:hover:text-text before:absolute before:-inset-y-1 before:inset-x-0 before:content-[''] focus-visible:outline-offset-0 not-data-checked:active:opacity-60 not-data-checked:active:duration-100 data-checked:font-semibold data-checked:text-text"
        >
          {o.label}
        </SegmentedControlItem>
      ))}
    </Root>
  );
}
