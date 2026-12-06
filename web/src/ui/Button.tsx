import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { cn, TEXT_COLOR, TEXT_SIZE, withDefaults } from "./cn";
import { Spinner } from "./Spinner";

export type ButtonVariant = "primary" | "secondary" | "destructive" | "plain" | "icon";

const base =
  "relative inline-flex select-none items-center justify-center gap-2 font-sans transition-[transform,opacity,background-color] duration-100 ease-out enabled:active:scale-[0.97] enabled:active:opacity-90 disabled:cursor-not-allowed motion-reduce:enabled:active:scale-100 aria-disabled:cursor-not-allowed";

const variants: Record<ButtonVariant, string> = {
  // PrimaryButton.swift: capsule, 48 pt, callout semibold, brand fill, 50 % opacity when disabled.
  // A loading button is disabled too but keeps full colour behind its spinner, as on iOS.
  primary:
    "min-h-12 rounded-full bg-brand px-6 py-3 text-callout font-semibold text-on-brand disabled:not-aria-busy:opacity-50",
  secondary:
    "min-h-12 rounded-full bg-surface-2 px-6 py-3 text-callout font-semibold text-text disabled:not-aria-busy:opacity-50",
  destructive:
    "min-h-12 rounded-full bg-danger px-6 py-3 text-callout font-semibold text-on-danger disabled:not-aria-busy:opacity-50",
  plain:
    "min-h-11 rounded-full px-3 py-2 text-callout font-semibold text-link hover:underline disabled:text-text-3 disabled:no-underline",
  icon: "size-11 shrink-0 rounded-full text-text-2 hover:bg-surface-2 disabled:opacity-50",
};

/** What a caller's `className` replaces in a variant: height, padding, text size and colour. */
const OVERRIDABLE = [/^min-h-/, /^px-/, /^py-/, TEXT_SIZE, TEXT_COLOR];

/** Class names for a link or other element that should look like a button. */
export function buttonClass(variant: ButtonVariant = "primary", options: { block?: boolean; className?: string } = {}) {
  return withDefaults(cn(base, variants[variant], options.block && "w-full"), options.className, OVERRIDABLE);
}

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  /** Fills the width of its container, like the iOS full-width actions. */
  block?: boolean;
  /** Shows a spinner in place of the label and blocks presses. */
  loading?: boolean;
  /** For `variant="icon"`, the accessible name is required. */
  "aria-label"?: string;
  ref?: Ref<HTMLButtonElement>;
  children?: ReactNode;
};

export function Button({
  variant = "primary",
  block,
  loading = false,
  disabled,
  className,
  children,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClass(variant, { block, className })}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {/* opacity-0, not invisible: a hidden label would leave the busy button with no name. */}
      <span className={cn("inline-flex items-center justify-center gap-2", loading && "opacity-0")}>{children}</span>
      {loading && <Spinner className="absolute" />}
    </button>
  );
}
