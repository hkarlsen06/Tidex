import { Select as Root, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@ui-sdk/react/select";
import { Check, ChevronsUpDown } from "lucide-react";
import { useId } from "react";
import { cn } from "./cn";
import { FieldShell, type FieldProps, inputFrame } from "./Field";
import { popupPanel } from "./popup";

export type SelectOption<T extends string> = { value: T; label: string; disabled?: boolean };

/**
 * The trigger's look. `box` is a form's full-width input box. `compact` is a 36 px borderless pill
 * for the trailing side of a list row, like an iOS menu picker, with a 44 px tap area. `choice` is a
 * full-width borderless field with the value in medium weight, like the iOS menu pickers that
 * narrow a pay agreement (TariffSetupSelector.choiceLabel).
 */
export const selectLooks = {
  // A button, so unlike a text box it marks focus only for the keyboard, not after a tap or when a sheet opens on it.
  box: cn(inputFrame, "min-w-0 justify-between text-start focus-visible:border-focus focus-visible:shadow-[inset_0_0_0_1px_var(--tx-focus)]"),
  compact:
    "relative inline-flex min-h-9 min-w-0 max-w-full items-center gap-1 rounded-md border-0 bg-surface-2 px-3 text-body text-text transition-colors before:absolute before:-inset-y-1 before:inset-x-0 before:content-[''] enabled:hover:bg-[color-mix(in_srgb,var(--tx-surface-2)_93%,var(--tx-text))] disabled:opacity-50",
  choice:
    "flex min-h-11 w-full min-w-0 items-center justify-between gap-2 rounded-md border-0 bg-surface-2 px-3 py-2 text-start text-body font-medium text-text transition-colors enabled:hover:bg-surface-2/70 disabled:opacity-50",
} as const;

/** A single-choice picker. Opens as a sheet on small touch screens. */
export function Select<T extends string>({
  value,
  onValueChange,
  options,
  placeholder,
  disabled,
  look = "box",
  ...field
}: FieldProps & {
  look?: keyof typeof selectLooks;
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
          <SelectTrigger {...aria} className={cn(selectLooks[look], "h-auto after:hidden disabled:cursor-not-allowed enabled:active:bg-text/10 data-open:text-link")}>
            <SelectValue className="truncate data-placeholder:text-text-3" />
            <ChevronsUpDown className="size-4 shrink-0 text-text-3" aria-hidden />
          </SelectTrigger>
          <SelectContent className={cn(popupPanel, "min-w-(--anchor-width) max-w-[calc(100vw-1.5rem)] data-[presentation=sheet]:max-w-full data-[presentation=sheet]:bg-surface")}>
            {options.map((o) => (
              <SelectItem
                key={o.value}
                value={o.value}
                disabled={o.disabled}
                className="flex h-auto min-h-11 cursor-pointer items-center gap-2 rounded-sm px-3 py-2 text-body whitespace-normal text-text transition-colors data-disabled:cursor-not-allowed data-disabled:opacity-50 data-highlighted:bg-text/6 data-highlighted:active:bg-text/10"
              >
                <span className="min-w-0 flex-1 wrap-anywhere">{o.label}</span>
                <Check className={cn("size-4 shrink-0 text-link", o.value !== value && "invisible")} aria-hidden />
              </SelectItem>
            ))}
          </SelectContent>
        </Root>
      )}
    </FieldShell>
  );
}
