import { type ChangeEvent, type KeyboardEvent, type Ref, useEffect, useLayoutEffect, useRef, useState } from "react";
import { completeTimeDigits, digitsOf, formatTimeDigits, heldTime, type Hhmm, parseTime, timeText } from "./timeInput";

/** Digit index the caret is after, so the caret can be put back once the text is reformatted. */
const digitsBefore = (text: string, caret: number) => digitsOf(text.slice(0, caret)).length;
const caretFor = (digits: number, total: number) => (total >= 3 && digits > 2 ? digits + 1 : digits);

type Options = {
  field: "start" | "end";
  /** "HH:mm"; a midnight end is held as 00:00, and an end of 24:00 is read the same way. */
  value: Hhmm | null;
  onValueChange: (value: Hhmm | null) => void;
  /** Focus moves here when four digits make a time. */
  onAdvance?: () => void;
  /** Backspace in an emptied field hands focus back. */
  onRetreat?: () => void;
  inputRef?: Ref<HTMLInputElement>;
};

/**
 * The iOS time field's typing (TimeInputTextField): four digits become HH:MM, a partial entry
 * completes on Enter or when the field loses focus, and an end field shows and takes 24:00.
 */
export function useTimeText({ field, value: given, onValueChange, onAdvance, onRetreat, inputRef }: Options) {
  const value = given === "24:00" ? "00:00" : given;
  const [text, setText] = useState(timeText(value, field));
  const [focused, setFocused] = useState(false);
  const element = useRef<HTMLInputElement | null>(null);
  const caret = useRef<number | null>(null);

  // A time chosen elsewhere (a chip, a draft) replaces the text; an emptied value only clears an unfocused field.
  // Digits still being typed stay as they are while the value is the time they stand for.
  useEffect(() => {
    if (value !== null) setText((current) => (parseTime(current) === value || (focused && heldTime(digitsOf(current)) === value) ? current : timeText(value, field)));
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
    const held = heldTime(digits);
    if (held !== value) onValueChange(held);
    return digits.length === 4 ? held : null;
  };

  /** Turns a partial entry into the time it stands for, as leaving the field does. */
  const complete = () => {
    const completed = completeTimeDigits(digitsOf(text));
    if (!completed) return false;
    setText(completed.text);
    if (completed.value !== value) onValueChange(completed.value);
    return true;
  };

  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const raw = event.target.value;
    const digits = digitsOf(raw).slice(0, 4);
    const atEnd = (event.target.selectionStart ?? raw.length) >= raw.length;
    const parsed = commit(digits, atEnd ? digits.length : Math.min(digitsBefore(raw, event.target.selectionStart ?? 0), digits.length));
    if (parsed !== null && atEnd) onAdvance?.();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      if (complete() || parseTime(text) !== null) onAdvance?.();
      return;
    }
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
    complete();
  };

  const digitCount = digitsOf(text).length;
  const invalid = text !== "" && (digitCount === 4 || !focused) && parseTime(text) === null;

  return {
    focused,
    invalid,
    inputProps: {
      ref: (node: HTMLInputElement | null) => {
        element.current = node;
        if (typeof inputRef === "function") inputRef(node);
        else if (inputRef) inputRef.current = node;
      },
      value: text,
      onChange,
      onKeyDown,
      onFocus: () => setFocused(true),
      onBlur,
      inputMode: "numeric" as const,
      autoComplete: "off",
      dir: "ltr" as const,
    },
  };
}
