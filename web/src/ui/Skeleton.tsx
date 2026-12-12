import { useEffect, useState } from "react";
import { t } from "@/i18n";
import { cn } from "./cn";

/** A load that ends sooner than this goes straight to its content, without the rows showing. */
const SHOW_AFTER_MS = 150;

/** A placeholder block while data loads. Hidden from screen readers; pair a page with one status label. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("animate-pulse rounded-xs bg-surface-2 motion-reduce:animate-none", className)} />;
}

/**
 * Placeholder rows. They announce "Loading..." once (iOS LoadingView); `label={null}` leaves that to a status the page already has.
 * They hold their place at once but fade in only once a load takes a moment, so a quick one goes straight to its content.
 */
export function SkeletonRows({
  rows = 3,
  label = t("common.loading"),
  variant = "detail",
}: {
  rows?: number;
  label?: string | null;
  variant?: "detail" | "value";
}) {
  // A timer rather than an animation delay, so a quick load leaves no fade behind, pending and cut off.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), SHOW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div
      role={label ? "status" : undefined}
      aria-label={label ?? undefined}
      className={cn("grouped-separators overflow-hidden rounded-lg bg-surface shadow-subtle", slow ? "animate-fade-in" : "opacity-0")}
    >
      {Array.from({ length: rows }, (_, i) =>
        variant === "value" ? (
          <div key={i} aria-hidden className="flex min-h-12 items-center justify-between gap-3 px-4 py-2.5">
            <Skeleton className={cn("h-3.5", i % 2 ? "w-1/3" : "w-2/5")} />
            <Skeleton className="h-3.5 w-1/5" />
          </div>
        ) : (
          <div key={i} aria-hidden className="flex items-center gap-3 px-4 py-3.5">
            <Skeleton className="size-8 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-2/5" />
              <Skeleton className="h-3 w-1/4" />
            </div>
          </div>
        ),
      )}
    </div>
  );
}
