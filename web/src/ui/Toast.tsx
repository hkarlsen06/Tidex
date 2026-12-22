import { Toast, ToastAction, ToastClose, ToastDescription, ToastRegion, ToastTitle, toast } from "@ui-sdk/react/toast";
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from "lucide-react";
import { t } from "@/i18n";

export { toast };

const icons = { success: CircleCheck, error: CircleAlert, warning: TriangleAlert, info: Info } as const;
const tints = { success: "text-success", error: "text-danger", warning: "text-warning", info: "text-link" } as const;

/** Mount once at the root. Call `toast(...)`, `toast.success(...)`, `toast.error(...)` from anywhere. */
export function ToastHost() {
  return (
    <ToastRegion aria-label={t("web.a11y.notifications")} side="top" align="center" className="pointer-events-none [view-transition-name:toasts] top-[max(0.75rem,env(safe-area-inset-top))] z-60 m-0 w-full max-w-[26rem] items-center gap-2 px-4">
      {(state) => {
        const type = (state as { type?: keyof typeof icons }).type;
        const Icon = type ? icons[type] : null;
        return (
          // Its motion is in app.css. The padding sits inside, so the height ui-sdk measures for it holds while it opens and closes.
          // It lands over whatever the page shows, so its fill is opaque. Through glass, headings and amounts showed behind the text.
          <Toast className="pointer-events-auto block max-w-full rounded-card bg-surface shadow-floating dark:bg-surface-2">
            <div className="flex items-start gap-3 px-4 py-3">
              {Icon && <Icon className={`mt-0.5 size-5 shrink-0 ${type ? tints[type] : ""}`} aria-hidden />}
              <div className="min-w-0 flex-1 text-pretty wrap-anywhere">
                <ToastTitle className="text-subheadline font-semibold text-text" />
                <ToastDescription className="mt-0.5 text-footnote text-text-2" />
                <ToastAction className="press-control relative mt-1 rounded-xs text-subheadline font-semibold text-link underline-offset-2 hover:underline before:absolute before:-inset-x-2 before:-inset-y-3 before:content-['']" />
              </div>
              <ToastClose aria-label={t("common.dismiss")} className="relative -m-1.5 grid size-8 shrink-0 place-items-center rounded-full text-text-3 transition-[color,scale] duration-200 ease-spring before:absolute before:-inset-1.5 before:content-[''] hover:text-text active:scale-90 active:duration-100 active:ease-out motion-reduce:active:scale-100">
                <X className="size-4" aria-hidden />
              </ToastClose>
            </div>
          </Toast>
        );
      }}
    </ToastRegion>
  );
}
