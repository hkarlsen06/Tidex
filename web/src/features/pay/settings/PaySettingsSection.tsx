import type { ReactNode } from "react";
import { cn } from "@/ui/cn";
import { Collapse } from "@/ui/Collapse";

/** A titled group of rows on a rounded surface, with a line between rows (PaySettingsSection.swift). */
export function PaySettingsSection({
  title,
  footer,
  children,
  className,
}: {
  title?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("flex w-full flex-col gap-1.5", className)}>
      {title && <h2 className="px-4 text-footnote font-medium text-text-2">{title}</h2>}
      <div className="grouped-separators overflow-hidden rounded-lg bg-surface">{children}</div>
      <Collapse open={!!footer} gap={6}>
        {footer && <p className="px-4 text-footnote text-text-2">{footer}</p>}
      </Collapse>
    </section>
  );
}

/**
 * The setting's name on the left and its value or control on the right. The value never wraps.
 * When the two don't fit on one line, the value moves to its own line, still at the end.
 */
export function PaySettingsRow({ title, children, className }: { title: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-0.5 px-4 py-1.5", className)}>
      <span className="text-body text-text">{title}</span>
      <span className="ms-auto whitespace-nowrap text-body text-text-2 tabular">{children}</span>
    </div>
  );
}

/** A line of text in a section, as tall as a row (PaySetupText). */
export function PaySettingsText({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("flex min-h-13 items-center px-4 py-3 text-body text-text", className)}>{children}</p>;
}
