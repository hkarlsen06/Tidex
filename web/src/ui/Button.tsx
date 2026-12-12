import { AnimatePresence, motion } from "motion/react";
import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { cn, TEXT_COLOR, TEXT_SIZE, withDefaults } from "./cn";
import { ease, fade } from "./motion";
import { Spinner } from "./Spinner";

export type ButtonVariant = "primary" | "secondary" | "destructive" | "plain" | "icon";

const base =
  "press-control relative inline-flex min-w-0 max-w-full select-none items-center justify-center gap-2 text-center font-sans wrap-anywhere disabled:cursor-not-allowed aria-disabled:cursor-not-allowed aria-busy:cursor-progress";

const variants: Record<ButtonVariant, string> = {
  // PrimaryButton.swift: capsule, 48 pt, callout semibold, brand fill, 50 % opacity when disabled.
  // A loading button is disabled too but keeps full colour behind its spinner, as on iOS.
  // Hover mixes a filled button's fill a little towards the text colour: darker in light mode, lighter in dark.
  primary:
    "min-h-12 rounded-full bg-brand px-6 py-3 text-callout font-semibold text-on-brand disabled:not-aria-busy:opacity-50 aria-disabled:not-aria-busy:opacity-50 hover:not-disabled:bg-[color-mix(in_srgb,var(--tx-brand)_93%,var(--tx-text))]",
  secondary:
    "min-h-12 rounded-full bg-surface-2 px-6 py-3 text-callout font-semibold text-text disabled:not-aria-busy:opacity-50 aria-disabled:not-aria-busy:opacity-50 hover:not-disabled:bg-[color-mix(in_srgb,var(--tx-surface-2)_93%,var(--tx-text))]",
  destructive:
    "min-h-12 rounded-full bg-danger px-6 py-3 text-callout font-semibold text-on-danger disabled:not-aria-busy:opacity-50 aria-disabled:not-aria-busy:opacity-50 hover:not-disabled:bg-[color-mix(in_srgb,var(--tx-danger)_93%,var(--tx-text))]",
  plain:
    "min-h-11 rounded-full px-3 py-2 text-callout font-semibold text-link underline-offset-4 hover:underline disabled:text-text-3 aria-disabled:text-text-3",
  icon: "size-11 shrink-0 rounded-full text-text-2 hover:bg-surface-2 disabled:not-aria-busy:opacity-50 aria-disabled:opacity-50",
};

/**
 * What a caller's `className` replaces in a variant: height, padding, text size and colour, and the
 * fill. A caller's fill takes the variant's hover fill with it, or hovering would swap the tint away.
 */
const OVERRIDABLE = [/^min-h-/, /^px-/, /^py-/, TEXT_SIZE, TEXT_COLOR, /^(hover:(not-disabled:)?)?bg-/];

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
      {/* opacity-0, not invisible: a hidden label would leave the busy button with no name. The label
          and the spinner crossfade in place, so the leaving one drops away at once and the two never
          sit over each other. */}
      <span className={cn("inline-flex min-w-0 items-center justify-center gap-2 text-balance transition-opacity ease-out [&>svg]:shrink-0", loading ? "opacity-0 duration-100" : "duration-200")}>
        {children}
      </span>
      <AnimatePresence initial={false}>
        {loading && (
          <motion.span
            key="spinner"
            className="absolute inline-flex"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: fade.in }}
            exit={{ opacity: 0, transition: { duration: 0.1, ease: ease.out } }}
          >
            <Spinner />
          </motion.span>
        )}
      </AnimatePresence>
    </button>
  );
}
