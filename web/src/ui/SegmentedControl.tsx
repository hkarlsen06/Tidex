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
      className={cn("relative isolate flex w-full rounded-full border-0 bg-surface-2 p-0.5", className)}
    >
      <SegmentedControlIndicator className="absolute top-(--segmented-control-indicator-top) left-(--segmented-control-indicator-left) -z-10 h-(--segmented-control-indicator-height) w-(--segmented-control-indicator-width) rounded-full border-0 bg-surface shadow-subtle transition-[left,width] duration-200 ease-spring not-data-visible:hidden data-[activation-direction=none]:transition-none" />
      {options.map((o) => (
        <SegmentedControlItem
          key={o.value}
          value={o.value}
          className="relative min-h-9 flex-1 rounded-full px-3 text-subheadline font-medium text-text-2 before:absolute before:-inset-y-1 before:inset-x-0 before:content-[''] focus-visible:outline-offset-0 data-checked:font-semibold data-checked:text-text"
        >
          {o.label}
        </SegmentedControlItem>
      ))}
    </Root>
  );
}
