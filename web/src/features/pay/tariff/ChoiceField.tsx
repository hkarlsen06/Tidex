import { ChevronsUpDown } from "lucide-react";
import { type ReactNode, useId } from "react";
import { FieldShell, selectLooks } from "@/ui";
import { labelIdFor } from "@/ui/Field";

/**
 * A labelled field that opens a searchable sheet, like choiceLabel in TariffSetupSelector.swift. It
 * looks like `<Select look="choice">`, which can't search. The label and the current value together
 * name the button, so "Agreement" finds it by role and name.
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
  const id = useId();
  const valueId = useId();
  return (
    <FieldShell id={id} label={label} className={className}>
      {(aria) => (
        <button
          {...aria}
          type="button"
          onClick={onOpen}
          aria-haspopup="dialog"
          aria-labelledby={`${labelIdFor(id)} ${valueId}`}
          data-testid={testId}
          className={selectLooks.choice}
        >
          <span className="min-w-0 flex-1">
            <span id={valueId} className="block">
              {value}
            </span>
            {children}
          </span>
          <ChevronsUpDown className="size-4 shrink-0 text-text-3" aria-hidden />
        </button>
      )}
    </FieldShell>
  );
}

/** Case, accent and width-insensitive match, like localizedStandardContains. */
export function matchesSearch(haystack: string, query: string): boolean {
  const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return fold(haystack).includes(fold(query.trim()));
}
