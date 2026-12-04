import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/ui/cn";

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
}: {
  title: ReactNode;
  value: ReactNode;
  subtitle?: ReactNode;
  onClick?: () => void;
  testId?: string;
}) {
  const content = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-body text-text">{title}</span>
        {subtitle && <span className="mt-0.5 block text-footnote text-text-2">{subtitle}</span>}
      </span>
      <span className={cn("text-body text-text-2 tabular text-end", subtitle ? "max-w-[45%]" : "shrink-0")}>{value}</span>
      {onClick && <ChevronRight className="size-4 shrink-0 text-text-3 rtl:-scale-x-100" aria-hidden />}
    </>
  );
  const layout = "flex min-h-13 w-full items-center gap-3 px-4 py-2 text-start";
  if (!onClick) {
    return (
      <div className={layout} data-testid={testId}>
        {content}
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className={cn(layout, "transition-colors hover:bg-surface-2/60 active:bg-surface-2 focus-visible:-outline-offset-2")}
    >
      {content}
    </button>
  );
}
