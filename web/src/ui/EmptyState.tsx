import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "./cn";

export function EmptyState({
  icon: Icon,
  title,
  message,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: ReactNode;
  message?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mx-auto flex max-w-sm flex-col items-center px-6 py-12 text-center", className)}>
      {Icon && <Icon className="mb-4 size-10 text-text-3" strokeWidth={1.5} aria-hidden />}
      <h2 className="text-title3 font-semibold text-text">{title}</h2>
      {message && <p className="mt-2 text-subheadline text-text-2">{message}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}
