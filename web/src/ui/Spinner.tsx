import { LoaderCircle } from "lucide-react";
import { cn } from "./cn";

/** Keeps turning, slower, under reduced motion (app.css), as iOS's ProgressView does, so a wait never looks hung. */
export function Spinner({ className, label }: { className?: string; label?: string }) {
  return (
    <LoaderCircle
      data-spinner=""
      className={cn("size-5 animate-spin", className)}
      strokeWidth={2}
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}
