import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "./cn";

export function EmptyState({
  icon: Icon,
  title,
  message,
  action,
  className,
  heading: Heading = "h2",
}: {
  icon?: LucideIcon;
  title: ReactNode;
  message?: ReactNode;
  action?: ReactNode;
  className?: string;
  /** h1 when the empty state is the whole screen, as on Not Found. */
  heading?: "h1" | "h2";
}) {
  return (
    <div className={cn("mx-auto flex max-w-sm animate-rise-in flex-col items-center px-6 py-12 text-center", className)}>
      {Icon && <Icon className="mb-4 size-10 text-text-3" strokeWidth={1.5} aria-hidden />}
      <Heading className="text-title3 font-semibold text-text">{title}</Heading>
      {message && <p className="mt-2 text-subheadline text-text-2">{message}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}
