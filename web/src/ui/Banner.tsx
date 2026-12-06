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

/** Inline message under a form or above a list (ErrorBanner / SuccessBanner on iOS). */
export function Banner({ tone = "error", children, onDismiss, action, className }: BannerProps) {
  const { box, icon: Icon } = tones[tone];
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn("flex items-start gap-3 rounded-md px-4 py-3 text-subheadline", box, className)}
    >
      <Icon className="mt-0.5 size-5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1 text-pretty text-text">
        {children}
        {action && <div className="mt-2">{action}</div>}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t("common.dismiss")}
          className="relative -m-1.5 grid size-8 shrink-0 place-items-center rounded-full text-text-3 transition-colors before:absolute before:-inset-1.5 before:content-[''] hover:text-text"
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
