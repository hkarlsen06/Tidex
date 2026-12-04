import { ChevronsUpDown } from "lucide-react";
import { type ReactNode, useId } from "react";
import { cn } from "@/ui";

/**
 * A labelled button that opens a picker, like choiceLabel in TariffSetupSelector.swift.
 * The label and the current value together name the button, so "Agreement" finds it by role and name.
 */
export function ChoiceField({
  label,
  value,
  onOpen,
  testId,
  children,
  className,
}: {
  label: ReactNode;
  /** The current choice as text. */
  value: ReactNode;
  onOpen: () => void;
  testId?: string;
  /** Extra lines inside the button, such as a rate. They are not part of the name. */
  children?: ReactNode;
  className?: string;
}) {
  const labelId = useId();
  const valueId = useId();
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <span id={labelId} className="text-subheadline font-medium text-text-2">
        {label}
      </span>
      <button
        type="button"
        onClick={onOpen}
        aria-haspopup="dialog"
        aria-labelledby={`${labelId} ${valueId}`}
        data-testid={testId}
        className="flex min-h-11 w-full items-center gap-2 rounded-md bg-surface-2 px-3 py-2 text-start transition-colors hover:bg-surface-2/70 focus-visible:outline-2 focus-visible:outline-brand"
      >
        <span className="min-w-0 flex-1">
          <span id={valueId} className="block text-body font-medium text-text">
            {value}
          </span>
          {children}
        </span>
        <ChevronsUpDown className="size-4 shrink-0 text-text-3" aria-hidden />
      </button>
    </div>
  );
}

/** Case, accent and width-insensitive match, like localizedStandardContains. */
export function matchesSearch(haystack: string, query: string): boolean {
  const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return fold(haystack).includes(fold(query.trim()));
}
