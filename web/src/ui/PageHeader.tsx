import { Link, type LinkProps } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";
import type { ReactNode } from "react";
import { t } from "@/i18n";
import { cn } from "./cn";

/**
 * The large title at the top of a screen, like an iOS navigation bar with a large title.
 * `back` renders a back link for pushed screens (hidden on wide layouts if `backOnNarrowOnly`).
 */
export function PageHeader({
  title,
  subtitle,
  back,
  onBack,
  backOnNarrowOnly,
  actions,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  back?: LinkProps;
  /** Replaces the back link's navigation, for a page opened from somewhere other than its parent. */
  onBack?: () => void;
  backOnNarrowOnly?: boolean;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("@container/page-header pt-4 pb-3 md:pt-5 md:pb-4", className)}>
      {back && (
        <Link
          {...back}
          onClick={onBack && ((event) => { event.preventDefault(); onBack(); })}
          className={cn(
            // Dims while pressed, as a navigation bar button does on iOS.
            "-ms-2 mb-1 inline-flex min-h-11 items-center gap-0.5 rounded-full pe-3 text-body text-link underline-offset-4 transition-opacity hover:underline active:opacity-60 active:duration-100",
            backOnNarrowOnly && "md:hidden",
          )}
        >
          <ChevronLeft className="size-6 rtl:-scale-x-100" aria-hidden />
          {t("common.back")}
        </Link>
      )}
      <div className="flex min-h-11 flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 max-w-full">
          <h1 className="text-large-title font-bold tracking-tight text-balance text-text @max-[16.5rem]/page-header:text-title">{title}</h1>
          {subtitle && <p className="mt-1 text-subheadline text-text-2">{subtitle}</p>}
        </div>
        {/* Reserve the toolbar height before an action arrives with the data. */}
        {actions && <div className="ms-auto flex min-h-11 min-w-0 max-w-full items-center gap-1">{actions}</div>}
      </div>
    </header>
  );
}
