import { CircleAlert, CircleCheck, TriangleAlert, X } from "lucide-react";
import type { ReactNode } from "react";
import { t } from "@/i18n";
import { cn } from "./cn";

type Tone = "error" | "warning" | "success";

const tones: Record<Tone, { box: string; icon: typeof CircleAlert }> = {
  error: { box: "bg-danger/12 text-danger", icon: CircleAlert },
  warning: { box: "bg-warning/12 text-warning", icon: TriangleAlert },
  success: { box: "bg-success/15 text-success", icon: CircleCheck },
};

export type BannerProps = {
  tone?: Tone;
  children: ReactNode;
  /** Shows a dismiss button when set. */
  onDismiss?: () => void;
  action?: ReactNode;
  className?: string;
};

/**
 * Inline message under a form or above a list (ErrorBanner / SuccessBanner on iOS). It rises in as
 * it appears. A banner that comes and goes among other content goes in a Collapse, which gives it
 * room and takes it back.
 */
export function Banner({ tone = "error", children, onDismiss, action, className }: BannerProps) {
  const { box, icon: Icon } = tones[tone];
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn("flex animate-rise-in items-start gap-3 rounded-lg px-4 py-3 text-subheadline ring-1 ring-current/15 ring-inset", box, className)}
    >
      <Icon className="mt-0.5 size-5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1 text-pretty wrap-anywhere text-text">
        {children}
        {action && <div className="mt-2">{action}</div>}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t("common.dismiss")}
          className="relative -m-1.5 grid size-8 shrink-0 place-items-center rounded-full text-text-3 transition-[color,scale] duration-200 ease-spring before:absolute before:-inset-1.5 before:content-[''] hover:text-text active:scale-90 active:duration-100 active:ease-out motion-reduce:active:scale-100"
        >
          <X className="size-4" aria-hidden />
        </button>
      )}
    </div>
  );
}

export const ErrorBanner = (props: Omit<BannerProps, "tone">) => <Banner tone="error" {...props} />;
export const SuccessBanner = (props: Omit<BannerProps, "tone">) => <Banner tone="success" {...props} />;
export const WarningBanner = (props: Omit<BannerProps, "tone">) => <Banner tone="warning" {...props} />;
