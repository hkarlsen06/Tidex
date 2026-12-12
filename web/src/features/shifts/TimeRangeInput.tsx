import { type ChangeEvent, type KeyboardEvent, type Ref, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import { cn } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { storedEndTime } from "./time";
import {
  completeTimeDigits,
  digitsOf,
  formatTimeDigits,
  type Hhmm,
  isPairActive,
  pairTimes,
  parseTime,
  type TimePair,
  timeText,
} from "./timeInput";

type Field = "start" | "end";

type TimeTextInputProps = {
  field: Field;
  label: string;
  value: Hhmm | null;
  onValueChange: (value: Hhmm | null) => void;
  /** Focus moves here when four digits make a time. */
  onAdvance: () => void;
  /** Backspace in an emptied field hands focus back. */
  onRetreat?: () => void;
  inputRef: Ref<HTMLInputElement>;
  disabled?: boolean;
};

/** Digit index the caret is after, so the caret can be put back once the text is reformatted. */
const digitsBefore = (text: string, caret: number) => digitsOf(text.slice(0, caret)).length;
const caretFor = (digits: number, total: number) => (total >= 3 && digits > 2 ? digits + 1 : digits);

function TimeTextInput({ field, label, value, onValueChange, onAdvance, onRetreat, inputRef, disabled }: TimeTextInputProps) {
  const id = useId();
  const [text, setText] = useState(timeText(value, field));
  const [focused, setFocused] = useState(false);
  const element = useRef<HTMLInputElement | null>(null);
  const caret = useRef<number | null>(null);

  // A time chosen elsewhere (a chip, a draft) replaces the text; an emptied value only clears an unfocused field.
  useEffect(() => {
    if (value !== null) setText((current) => (parseTime(current) === value ? current : timeText(value, field)));
    else if (!focused) setText("");
  }, [value, field, focused]);

  useLayoutEffect(() => {
    if (caret.current !== null && element.current) {
      element.current.setSelectionRange(caret.current, caret.current);
      caret.current = null;
    }
  });

  const commit = (digits: string, caretDigits: number) => {
    const formatted = formatTimeDigits(digits);
    setText(formatted);
    caret.current = caretFor(caretDigits, digits.length);
    const parsed = digits.length === 4 ? parseTime(formatted) : null;
    onValueChange(parsed);
    return parsed;
  };

  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const raw = event.target.value;
    const digits = digitsOf(raw).slice(0, 4);
    const atEnd = (event.target.selectionStart ?? raw.length) >= raw.length;
    const parsed = commit(digits, atEnd ? digits.length : Math.min(digitsBefore(raw, event.target.selectionStart ?? 0), digits.length));
    if (parsed !== null && atEnd) onAdvance();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Backspace") return;
    const input = event.currentTarget;
    const digits = digitsOf(input.value);
    if (input.selectionStart === 0 && input.selectionEnd === 0 && digits.length <= 2) {
      event.preventDefault();
      commit("", 0);
      onRetreat?.();
    } else if (input.selectionStart === input.value.length && input.selectionEnd === input.value.length && digits.length > 0) {
      // Deleting the colon would change nothing, so take the last digit.
      event.preventDefault();
      commit(digits.slice(0, -1), digits.length - 1);
    }
  };

  const onBlur = () => {
    setFocused(false);
    const digits = digitsOf(text);
    if (digits.length === 0 || digits.length === 4) return;
    const completed = completeTimeDigits(digits);
    if (completed) {
      setText(completed.text);
      onValueChange(completed.value);
    }
  };

  const digitCount = digitsOf(text).length;
  const invalid = text !== "" && (digitCount === 4 || !focused) && parseTime(text) === null;

  return (
    <div
      className={cn(
        "@container flex min-h-[3.75rem] min-w-0 flex-col justify-center gap-1 rounded-lg border bg-surface-2 px-3 py-2 transition-[border-color,box-shadow,opacity]",
        // The focus ring is the border itself, thickened, so the box never draws a second ring around it.
        invalid ? "border-danger" : focused ? "border-focus" : "border-transparent hover:not-has-disabled:border-border",
        focused && (invalid ? "ring-1 ring-danger" : "ring-1 ring-focus"),
        disabled && "opacity-60",
      )}
    >
      <div className="flex flex-col items-stretch gap-0.5 @min-[7.5rem]:flex-row @min-[7.5rem]:items-center @min-[7.5rem]:gap-3">
        <label htmlFor={id} className="min-w-0 text-center text-caption font-semibold tracking-wide text-text-3 uppercase @min-[7.5rem]:text-start">
          {label}
        </label>
        <input
          id={id}
          ref={(node) => {
            element.current = node;
            if (typeof inputRef === "function") inputRef(node);
            else if (inputRef) inputRef.current = node;
          }}
          value={text}
          onChange={onChange}
          onKeyDown={onKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={onBlur}
          inputMode="numeric"
          autoComplete="off"
          placeholder="00:00"
          disabled={disabled}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${id}-error` : undefined}
          dir="ltr"
          className="min-w-0 flex-1 bg-transparent text-center text-title3 font-medium tabular-nums text-text outline-none placeholder:text-text-3 @min-[7.5rem]:min-w-[5ch]"
        />
      </div>
      {/* The field grows to the message instead of jumping, and its neighbour in the row grows with it. */}
      <Collapse open={invalid} gap={4}>
        <p id={`${id}-error`} role="alert" className="text-caption text-danger">
          {t("addShift.timeInput.invalid")}
        </p>
      </Collapse>
    </div>
  );
}

export type TimeRangeInputProps = {
  start: Hhmm | null;
  end: Hhmm | null;
  onChange: (times: { start: Hhmm | null; end: Hhmm | null }) => void;
  /** The most used start and end pairs; tapping the active one clears the times. */
  chips?: readonly TimePair[];
  disabled?: boolean;
  className?: string;
};

/** TimeRangePicker: start and end typed as digits, with the user's usual shift times as chips above. */
export function TimeRangeInput({ start, end, onChange, chips = [], disabled, className }: TimeRangeInputProps) {
  const startInput = useRef<HTMLInputElement | null>(null);
  const endInput = useRef<HTMLInputElement | null>(null);

  const choose = (pair: TimePair) => {
    (document.activeElement as HTMLElement | null)?.blur();
    onChange(isPairActive(pair, start, end) ? { start: null, end: null } : pairTimes(pair));
  };

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      {chips.length > 0 && (
        <ul className="-m-1 flex snap-x gap-2 overflow-x-auto p-1 sm:flex-wrap">
          {chips.map((pair) => {
            const active = isPairActive(pair, start, end);
            return (
              <li key={`${pair.start}-${pair.end}`} className="shrink-0 snap-start">
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={active}
                  onClick={() => choose(pair)}
                  dir="ltr"
                  className={cn(
                    "press-control min-h-11 rounded-md px-2.5 text-footnote font-medium tabular-nums disabled:opacity-50",
                    active ? "bg-brand text-on-brand" : "bg-brand/10 text-link hover:bg-brand/15",
                  )}
                >
                  {pair.start}-{pair.end}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-3">
        <TimeTextInput
          field="start"
          label={t("common.start")}
          value={start}
          onValueChange={(next) => onChange({ start: next, end })}
          onAdvance={() => endInput.current?.focus()}
          inputRef={startInput}
          disabled={disabled}
        />
        <TimeTextInput
          field="end"
          label={t("common.end")}
          value={end}
          onValueChange={(next) => onChange({ start, end: next })}
          onAdvance={() => endInput.current?.blur()}
          onRetreat={() => startInput.current?.focus()}
          inputRef={endInput}
          disabled={disabled}
        />
      </div>
    </div>
  );
}

/** How a start and end are saved: a midnight end is 24:00. */
export const savedTimes = (start: Hhmm, end: Hhmm) => ({ start_time: start, end_time: storedEndTime(end, start) });
