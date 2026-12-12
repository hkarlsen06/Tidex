import type { ReactNode } from "react";
import type { MessageKey } from "@/i18n";
import { cn, TEXT_SIZE, withDefaults } from "./cn";

/** WorkplaceColor.curatedHexPalette (WorkplaceNameText.swift), in display order, with the swatch names. */
export const JOB_COLORS: readonly { hex: string; name: MessageKey }[] = [
  { hex: "#3B82F6", name: "common.accessibility.color.blue" },
  { hex: "#22C55E", name: "common.accessibility.color.green" },
  { hex: "#EF4444", name: "common.accessibility.color.red" },
  { hex: "#F59E0B", name: "common.accessibility.color.amber" },
  { hex: "#A855F7", name: "common.accessibility.color.purple" },
  { hex: "#14B8A6", name: "common.accessibility.color.teal" },
  { hex: "#EC4899", name: "common.accessibility.color.pink" },
  { hex: "#06B6D4", name: "common.accessibility.color.cyan" },
  { hex: "#6366F1", name: "common.accessibility.color.indigo" },
  { hex: "#8B5CF6", name: "common.accessibility.color.violet" },
  { hex: "#10B981", name: "common.accessibility.color.emerald" },
  { hex: "#84CC16", name: "common.accessibility.color.lime" },
  { hex: "#F97316", name: "common.accessibility.color.orange" },
  { hex: "#EAB308", name: "common.accessibility.color.yellow" },
  { hex: "#F43F5E", name: "common.accessibility.color.rose" },
  { hex: "#D946EF", name: "common.accessibility.color.fuchsia" },
  { hex: "#0EA5E9", name: "common.accessibility.color.skyBlue" },
  { hex: "#2563EB", name: "common.accessibility.color.royalBlue" },
  { hex: "#16A34A", name: "common.accessibility.color.forestGreen" },
  { hex: "#DC2626", name: "common.accessibility.color.darkRed" },
  { hex: "#EA580C", name: "common.accessibility.color.burntOrange" },
  { hex: "#7C3AED", name: "common.accessibility.color.deepViolet" },
  { hex: "#0891B2", name: "common.accessibility.color.darkCyan" },
  { hex: "#BE123C", name: "common.accessibility.color.crimson" },
];

export const DEFAULT_JOB_COLOR = "#3B82F6";

/** TidexBlue, the badge of a job without a color (fallbackBadgeColor on iOS). */
export const JOB_BADGE_FALLBACK = "#2563EB";

/** `#RRGGBB` in upper case, or null when the stored value is not a 6-digit hex color. */
export function parseJobColor(value: string | null | undefined): string | null {
  const hex = (value ?? "").trim().replace(/^#/, "");
  return /^[0-9a-fA-F]{6}$/.test(hex) ? `#${hex.toUpperCase()}` : null;
}

/** WCAG relative luminance of a `#RRGGBB` color. */
export function relativeLuminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
}

/** White or black, whichever has the higher WCAG contrast on the fill (badgeForegroundColor on iOS). */
export function contrastText(hex: string): "#FFFFFF" | "#000000" {
  const l = relativeLuminance(hex);
  return 1.05 / (l + 0.05) >= (l + 0.05) / 0.05 ? "#FFFFFF" : "#000000";
}

export function JobColorDot({ color, className }: { color: string | null | undefined; className?: string }) {
  const hex = parseJobColor(color);
  if (!hex) return null;
  return <span aria-hidden className={cn("inline-block size-2.5 shrink-0 rounded-full", className)} style={{ background: hex }} />;
}

export function WorkplaceHeading({ name, color, className }: { name: string; color: string | null | undefined; className?: string }) {
  return (
    <span className={cn("inline-flex min-w-0 max-w-full items-start gap-2 text-text", className)}>
      <JobColorDot color={parseJobColor(color) ?? JOB_BADGE_FALLBACK} className="mt-[calc(0.5lh-0.3125rem)] ring-1 ring-text/25 ring-inset" />
      <bdi className="min-w-0 wrap-anywhere">{name}</bdi>
    </span>
  );
}

const BADGE_OVERRIDES = [TEXT_SIZE, /^font-/, /^px-/, /^py-/, /^rounded-/, /^leading-/];

const BADGE_SIZES = {
  regular: "py-1.5 text-subheadline font-semibold",
  /** The shift details header (ShiftDetailsSheet+Sections): footnote medium. */
  footnote: "py-1.5 text-footnote font-medium",
  /** A shift row's badge (ShiftRowCard): caption at regular weight. */
  small: "py-0.5 text-caption",
} as const;

/** A job name on its color, like WorkplaceNameText on iOS. Without a color it is plain text. */
export function JobBadge({
  color,
  children,
  size = "regular",
  className,
}: {
  color: string | null | undefined;
  children: ReactNode;
  size?: keyof typeof BADGE_SIZES;
  className?: string;
}) {
  const hex = parseJobColor(color);
  if (!hex) return <span dir="auto" className={withDefaults("font-medium text-text", className, BADGE_OVERRIDES)}>{children}</span>;
  return (
    <span
      dir="auto"
      className={withDefaults(cn("inline-block rounded-sm px-2 leading-tight wrap-anywhere", BADGE_SIZES[size]), className, BADGE_OVERRIDES)}
      style={{ background: hex, color: contrastText(hex) }}
    >
      {children}
    </span>
  );
}
