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
      {title && <h2 className="px-4 text-subheadline font-medium tabular-nums text-text-2">{title}</h2>}
      <div className="@container/pay grouped-separators overflow-hidden rounded-2xl bg-surface shadow-subtle">{children}</div>
      <Collapse open={!!footer} gap={8}>
        {footer && <p className="px-4 text-footnote leading-snug tabular-nums text-text-2">{footer}</p>}
      </Collapse>
    </section>
  );
}

/** A line of text in a section, as tall as a row (PaySetupText). */
export function PaySettingsText({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("flex min-h-13 items-center px-4 py-3 text-body tabular-nums text-text", className)}>{children}</p>;
}
