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
    <section className={cn("flex w-full min-w-0 flex-col gap-2 wrap-anywhere", className)}>
      {title && <h2 className="px-4 text-subheadline font-medium tabular text-text-2">{title}</h2>}
      <div className="@container/pay grouped-separators overflow-hidden rounded-2xl bg-surface shadow-subtle">{children}</div>
      <Collapse open={!!footer} gap={8}>
        {footer && <p className="px-4 text-footnote leading-snug tabular text-text-2">{footer}</p>}
      </Collapse>
    </section>
  );
}

/**
 * Keep the value together on the trailing edge when it fits on a line of its own.
 */
export function PaySettingsRow({ title, children, className }: { title: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-0.5 px-4 py-1.5", className)}>
      <span className="text-body text-text">{title}</span>
      <span className="ms-auto min-w-0 text-end text-body text-text-2 tabular">{children}</span>
    </div>
  );
}

/** A line of text in a section, as tall as a row (PaySetupText). */
export function PaySettingsText({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("flex min-h-13 items-center px-4 py-3 text-body tabular text-text", className)}>{children}</p>;
}
