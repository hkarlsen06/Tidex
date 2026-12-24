import { Eye, EyeOff } from "lucide-react";
import { type InputHTMLAttributes, type ReactNode, type Ref, useEffect, useId, useState } from "react";
import { currentLanguage, t } from "@/i18n";
import { cn } from "./cn";
import { Collapse } from "./Collapse";
import { currencyOption } from "./currency";

export type FieldProps = {
  label?: ReactNode;
  /** Keeps the label for screen readers only, like the iOS placeholder-only fields. */
  hideLabel?: boolean;
  hint?: ReactNode;
  /** Shown under the field in red; also marks the input invalid. */
  error?: ReactNode | null;
  className?: string;
};

type FieldShellProps = FieldProps & { id: string; children: (aria: AriaProps) => ReactNode };
type AriaProps = { id: string; "aria-invalid"?: true; "aria-describedby"?: string };
/** The label's id, for controls a `for` attribute cannot name (date and time segments). */
export const labelIdFor = (id: string) => `${id}-label`;

/** Label, hint and error wiring shared by every field. */
export function FieldShell({ id, label, hideLabel, hint, error, className, children }: FieldShellProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      {label && (
        <label id={labelIdFor(id)} htmlFor={id} className={cn("text-subheadline font-medium text-text-2", hideLabel && "sr-only")}>
          {label}
        </label>
      )}
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy })}
      {/* They open and close in place, so the fields below slide instead of jumping. The gap is gap-1.5. */}
      <Collapse open={!!error} gap={6}>
        {error && (
          <p id={errorId} className="text-footnote text-danger" role="alert">
            {error}
          </p>
        )}
      </Collapse>
      <Collapse open={!!hint} gap={6}>
        {hint && (
          <p id={hintId} className="text-footnote text-text-3">
            {hint}
          </p>
        )}
      </Collapse>
    </div>
  );
}

/**
 * The iOS input box: secondary surface, 12 px radius, 1 px border, red when invalid. Focus thickens
 * the border to 2 px in the focus colour instead of adding a ring outside it.
 */
export const inputFrame =
  "flex min-h-12 w-full min-w-0 items-center gap-2 rounded-lg border border-border bg-surface-2 px-4 text-body text-text outline-hidden transition-[border-color,box-shadow,opacity] hover:not-focus-within:not-has-disabled:not-has-aria-invalid:border-text-2 has-aria-invalid:not-focus-within:border-danger aria-invalid:not-focus-within:border-danger has-disabled:opacity-60";
export const inputBox = `${inputFrame} focus-within:border-focus focus-within:shadow-[inset_0_0_0_1px_var(--tx-focus)]`;
const inputReset =
  "min-w-0 flex-1 bg-transparent py-3 outline-none placeholder:text-text-3 disabled:cursor-not-allowed";

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "size"> & { ref?: Ref<HTMLInputElement> };

export function TextField({
  label,
  hideLabel,
  hint,
  error,
  className,
  leading,
  trailing,
  id: idProp,
  ...input
}: FieldProps & InputProps & { leading?: ReactNode; trailing?: ReactNode }) {
  const generated = useId();
  return (
    <FieldShell id={idProp ?? generated} label={label} hideLabel={hideLabel} hint={hint} error={error} className={className}>
      {(aria) => (
        <div className={inputBox}>
          {leading}
          <input {...input} {...aria} className={inputReset} />
          {trailing}
        </div>
      )}
    </FieldShell>
  );
}

export function PasswordField(props: FieldProps & Omit<InputProps, "type">) {
  const [visible, setVisible] = useState(false);
  return (
    <TextField
      {...props}
      type={visible ? "text" : "password"}
      autoCapitalize="none"
      spellCheck={false}
      trailing={
        <button
          type="button"
          disabled={props.disabled}
          onClick={() => setVisible((v) => !v)}
          aria-label={t("auth.password.show")}
          aria-pressed={visible}
          className="press-control -me-3 grid size-11 shrink-0 place-items-center rounded-full text-text-2 hover:bg-text/6 hover:text-text focus-visible:-outline-offset-2"
        >
          {visible ? <EyeOff className="size-5" aria-hidden /> : <Eye className="size-5" aria-hidden />}
        </button>
      }
    />
  );
}

/** The value of a decimal digit in any script. Unicode keeps each script's 0 to 9 in order. */
function digitValue(digit: string): string {
  const code = digit.codePointAt(0)!;
  let zero = code;
  while (/\p{Nd}/u.test(String.fromCodePoint(zero - 1))) zero--;
  return String((code - zero) % 10);
}

/** Reads a typed decimal in either "1 234,5" or "1,234.5" style. The last separator is the decimal one. */
export function parseDecimal(text: string): number | null {
  const ascii = text.replace(/\p{Nd}/gu, digitValue).replace(/\u066B/g, ".");
  const compact = ascii.replace(/[\s  ']/g, "").replace(/−/g, "-");
  if (compact === "" || compact === "-") return null;
  const lastSep = Math.max(compact.lastIndexOf(","), compact.lastIndexOf("."));
  const normalized =
    lastSep === -1
      ? compact
      : `${compact.slice(0, lastSep).replace(/[.,]/g, "")}.${compact.slice(lastSep + 1)}`;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

function formatForEditing(value: number | null, maxDecimals: number) {
  if (value === null) return "";
  return new Intl.NumberFormat(currentLanguage(), { maximumFractionDigits: maxDecimals, useGrouping: false }).format(value);
}

export type NumberFieldProps = FieldProps &
  Omit<InputProps, "value" | "defaultValue" | "onChange" | "type"> & {
    value: number | null;
    onValueChange: (value: number | null) => void;
    /** Digits kept after the decimal separator. 0 makes it a whole-number field. */
    maxDecimals?: number;
    leading?: ReactNode;
    trailing?: ReactNode;
  };

/** A locale-aware number input. Keeps what the person typed until it parses to another number. */
export function NumberField({ value, onValueChange, maxDecimals = 2, onBlur, ...props }: NumberFieldProps) {
  const [text, setText] = useState(() => formatForEditing(value, maxDecimals));
  useEffect(() => {
    if (parseDecimal(text) !== value) setText(formatForEditing(value, maxDecimals));
    // Only an outside change of `value` should rewrite the text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <TextField
      {...props}
      type="text"
      inputMode={maxDecimals > 0 ? "decimal" : "numeric"}
      autoComplete="off"
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const parsed = parseDecimal(e.target.value);
        const factor = 10 ** maxDecimals;
        onValueChange(parsed === null ? null : Math.round(parsed * factor) / factor);
      }}
      // Typing after the 0 a field opens with leaves "05" behind.
      onBlur={(e) => {
        if (/^0\d/.test(text) && parseDecimal(text) === value) setText(formatForEditing(value, maxDecimals));
        onBlur?.(e);
      }}
    />
  );
}

/** A NumberField with the job's currency symbol on the side iOS puts it. */
export function MoneyField({ currency, ...props }: NumberFieldProps & { currency: string }) {
  const { value, display } = currencyOption(currency);
  const symbol = <span className="shrink-0 text-text-2" aria-hidden>{value}</span>;
  return (
    <NumberField
      {...props}
      leading={display === "prefix" ? symbol : props.leading}
      trailing={display === "suffix" ? symbol : props.trailing}
      className={cn("tabular", props.className)}
    />
  );
}
