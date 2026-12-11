import { Check } from "lucide-react";
import { type ReactNode, useId } from "react";
import { cn } from "@/ui/cn";

/** One option in a list where exactly one is chosen, marked with a checkmark (PayChoiceRow in PayChoiceControls.swift). */
export function PayChoiceRow({
  title,
  subtitle,
  selected,
  onSelect,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  selected: boolean;
  onSelect: () => void;
}) {
  const subtitleId = useId();
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-describedby={subtitle ? subtitleId : undefined}
      onClick={onSelect}
      className="flex min-h-13 w-full items-center gap-3 px-4 py-2 text-start transition-colors hover:bg-surface-2/60 active:bg-surface-2 focus-visible:-outline-offset-2"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-body text-text">{title}</span>
        {subtitle && (
          <span id={subtitleId} className="block text-footnote text-text-2">
            {subtitle}
          </span>
        )}
      </span>
      <Check className={cn("size-5 shrink-0 text-link transition-opacity", !selected && "opacity-0")} aria-hidden />
    </button>
  );
}

/** The rows of one choice, named for screen readers; dividers match ListSection's. */
export function PayChoiceGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="radiogroup" aria-label={label} className="grouped-separators">
      {children}
    </div>
  );
}
