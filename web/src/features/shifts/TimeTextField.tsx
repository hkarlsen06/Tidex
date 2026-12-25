import { useId } from "react";
import { t } from "@/i18n";
import { type FieldProps, FieldShell, inputBox } from "@/ui/Field";
import type { Hhmm } from "./timeInput";
import { useTimeText } from "./useTimeText";

/**
 * A start or end time typed as digits, in the form fields' box. Unlike TimeField, an end field
 * takes and shows 24:00: it holds midnight as 00:00 (or reads a stored 24:00), so the save maps
 * it the way its row stores a midnight end.
 */
export function TimeTextField({
  field,
  value,
  onValueChange,
  disabled,
  error,
  ...shell
}: FieldProps & { field: "start" | "end"; value: Hhmm | null; onValueChange: (value: Hhmm | null) => void; disabled?: boolean }) {
  const id = useId();
  const { invalid, inputProps } = useTimeText({ field, value, onValueChange });
  return (
    <FieldShell id={id} error={invalid ? t("addShift.timeInput.invalid") : error} {...shell}>
      {(aria) => (
        <div className={inputBox}>
          <input
            {...aria}
            {...inputProps}
            placeholder="00:00"
            disabled={disabled}
            className="min-w-0 flex-1 bg-transparent py-3 text-body tabular-nums outline-none placeholder:text-text-3 disabled:cursor-not-allowed"
          />
        </div>
      )}
    </FieldShell>
  );
}
