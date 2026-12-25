import { motion } from "motion/react";
import type { ReactNode } from "react";
import { AutoHeight } from "@/ui/AutoHeight";
import { cn } from "@/ui/cn";
import { RowChevron } from "@/ui/List";
import { spring } from "@/ui/motion";

/**
 * A setting's name and value, with a note under the name when there is one. It is a button
 * with a chevron when it has an `onClick` (PaySettingsSummaryRow.swift).
 */
export function PaySettingsSummaryRow({
  title,
  value,
  subtitle,
  onClick,
  testId,
  resizes = false,
}: {
  title: ReactNode;
  value: ReactNode;
  subtitle?: ReactNode;
  onClick?: () => void;
  testId?: string;
  /** The subtitle comes, goes or changes length while the row is on screen, so the row glides to its new height. */
  resizes?: boolean;
}) {
  // While the row glides to a new height, the value and chevron glide to its new middle with it.
  const recenter = resizes ? { layout: "position" as const, transition: { layout: spring.size } } : {};
  // A subtitle wraps before the value does. Without one, the value wraps before the name does.
  const content = (
    <>
      <span className="flex min-w-0 flex-1 items-center gap-3 @max-[19rem]/pay:flex-col @max-[19rem]/pay:items-start @max-[19rem]/pay:gap-1">
        <span className={cn("min-w-0", subtitle ? "flex-1" : "@[19rem]/pay:max-w-3/5 @[19rem]/pay:shrink-0")}>
          <span className="block text-body text-text">{title}</span>
          {subtitle && <span className="mt-0.5 block text-footnote tabular-nums text-text-2">{subtitle}</span>}
        </span>
        <motion.span
          {...recenter}
          className={cn("min-w-0 text-body text-balance text-text-2 tabular-nums @[19rem]/pay:text-end", subtitle ? "@[19rem]/pay:max-w-3/5 @[19rem]/pay:shrink-0" : "@[19rem]/pay:flex-1")}
        >
          {value}
        </motion.span>
      </span>
      {onClick &&
        (resizes ? (
          <motion.span {...recenter} className="flex shrink-0">
            <RowChevron />
          </motion.span>
        ) : (
          <RowChevron />
        ))}
    </>
  );
  const layout = "flex min-h-13 w-full items-center gap-3 px-4 py-2 text-start";
  // The whole row glides, as its columns change width with the text beside them.
  const box = resizes ? "block w-full text-start" : layout;
  const inner = resizes ? (
    <AutoHeight>
      <span className={layout}>{content}</span>
    </AutoHeight>
  ) : (
    content
  );
  if (!onClick) {
    return (
      <div className={box} data-testid={testId}>
        {inner}
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className={cn(box, "row-interactive")}
    >
      {inner}
    </button>
  );
}
