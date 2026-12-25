import { DateInput } from "@ui-sdk/react/date-input";
import { TimeInput } from "@ui-sdk/react/time-input";
import { useId } from "react";
import { currentLocale } from "@/i18n";
import { cn } from "./cn";
import { FieldShell, type FieldProps, inputBox, labelIdFor } from "./Field";

// The part draws its own box, ring and height; the field wraps it in `inputBox`, so only the segments stay.
const segments = "flex h-auto items-center gap-0.5 self-center border-0 bg-transparent px-0 py-3 text-body tabular-nums shadow-none outline-none has-[:focus-visible]:outline-none [&_[data-slot$=segment]]:rounded-xxs [&_[data-slot$=segment]]:px-0.5 [&_[data-slot$=segment]]:outline-none [&_[data-slot$=segment]:focus]:bg-brand [&_[data-slot$=segment]:focus]:text-on-brand [&_[data-placeholder]]:text-text-3";

/** A date typed segment by segment in the locale's order. Value is ISO `yyyy-MM-dd` or null. */
export function DateField({
  value,
  onValueChange,
  min,
  max,
  disabled,
  ...field
}: FieldProps & { value: string | null; onValueChange: (value: string | null) => void; min?: string; max?: string; disabled?: boolean }) {
  const id = useId();
  return (
    <FieldShell id={id} {...field}>
      {(aria) => (
        <div className={inputBox}>
          <DateInput
            {...aria}
            aria-labelledby={field.label ? labelIdFor(aria.id) : undefined}
            value={value}
            onValueChange={(v) => onValueChange(v)}
            min={min}
            max={max}
            disabled={disabled}
            locale={currentLocale()}
            className={cn(segments, "flex-1")}
          />
        </div>
      )}
    </FieldShell>
  );
}

/** A time of day, 24 h or 12 h per locale. Value is `HH:mm` or null. */
export function TimeField({
  value,
  onValueChange,
  disabled,
  ...field
}: FieldProps & { value: string | null; onValueChange: (value: string | null) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <FieldShell id={id} {...field}>
      {(aria) => (
        <div className={inputBox}>
          <TimeInput
            {...aria}
            aria-labelledby={field.label ? labelIdFor(aria.id) : undefined}
            value={value}
            onValueChange={(v) => onValueChange(v)}
            disabled={disabled}
            locale={currentLocale()}
            className={cn(segments, "flex-1")}
          />
        </div>
      )}
    </FieldShell>
  );
}
