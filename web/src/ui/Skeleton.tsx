import { t } from "@/i18n";
import { cn } from "./cn";

/** A placeholder block while data loads. Hidden from screen readers; pair a page with one status label. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("animate-pulse rounded-xs bg-surface-2 motion-reduce:animate-none", className)} />;
}

/** Placeholder rows. They announce "Loading..." once (iOS LoadingView); `label={null}` leaves that to a status the page already has. */
export function SkeletonRows({ rows = 3, label = t("common.loading") }: { rows?: number; label?: string | null }) {
  return (
    <div role={label ? "status" : undefined} aria-label={label ?? undefined} className="overflow-hidden rounded-lg bg-surface">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} aria-hidden className="flex items-center gap-3 px-4 py-3.5 not-last:border-b not-last:border-separator">
          <Skeleton className="size-8 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-3 w-1/4" />
          </div>
        </div>
      ))}
    </div>
  );
}
