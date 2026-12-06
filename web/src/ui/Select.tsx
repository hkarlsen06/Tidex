import { Select as Root, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@ui-sdk/react/select";
import { Check, ChevronsUpDown } from "lucide-react";
import { useId } from "react";
import { cn } from "./cn";
import { FieldShell, type FieldProps, inputBox } from "./Field";

export type SelectOption<T extends string> = { value: T; label: string; disabled?: boolean };

/** A single-choice picker. Opens as a sheet on small touch screens. */
export function Select<T extends string>({
  value,
  onValueChange,
  options,
  placeholder,
  disabled,
  ...field
}: FieldProps & {
  value: T | null;
  onValueChange: (value: T) => void;
  options: readonly SelectOption<T>[];
  placeholder?: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <FieldShell id={id} {...field}>
      {(aria) => (
        <Root
          value={value}
          onValueChange={(next) => typeof next === "string" && onValueChange(next as T)}
          items={options.map((o) => ({ value: o.value, label: o.label, disabled: o.disabled }))}
          placeholder={placeholder}
          disabled={disabled}
          presentation="auto"
        >
          {/* min-w-0 drops ui-sdk's 12rem minimum, so the trigger keeps to the width the caller gives the field. */}
          <SelectTrigger {...aria} className={cn(inputBox, "min-w-0 justify-between text-start after:hidden")}>
            <SelectValue className="truncate data-placeholder:text-text-3" />
            <ChevronsUpDown className="size-4 shrink-0 text-text-3" aria-hidden />
          </SelectTrigger>
          <SelectContent className="min-w-(--anchor-width) rounded-lg border border-separator bg-surface p-1 shadow-floating">
            {options.map((o) => (
              <SelectItem
                key={o.value}
                value={o.value}
                disabled={o.disabled}
                className="flex min-h-11 cursor-default items-center gap-2 rounded-sm px-3 text-body text-text data-disabled:opacity-50 data-highlighted:bg-surface-2"
              >
                <span className="flex-1">{o.label}</span>
                {o.value === value && <Check className="size-4 text-link" aria-hidden />}
              </SelectItem>
            ))}
          </SelectContent>
        </Root>
      )}
    </FieldShell>
  );
}
