import { CircleAlert, CircleCheck } from "lucide-react";
import { t } from "@/i18n";
import { JOB_BADGE_FALLBACK, JobBadge, parseJobColor } from "@/ui/JobColor";

// PaySettingsJobHeader.swift. On iOS the screen's own title sits small in the navigation bar, so the
// job's name is the big title. The web page has no such bar, so the name is the page heading.

/** The job's name on its color, sized as the page title. */
export function PaySettingsJobTitle({ name, color }: { name: string; color: string | null | undefined }) {
  return (
    <JobBadge color={parseJobColor(color) ?? JOB_BADGE_FALLBACK} className="max-w-full text-title text-balance wrap-anywhere">
      {name}
    </JobBadge>
  );
}

/** The status line under the title for the default or unfinished job, or null for any other job. */
export function paySettingsJobStatus(isDefault: boolean, isConfigured: boolean) {
  if (isDefault) {
    return (
      <span className="flex items-center gap-1.5 text-footnote text-link">
        <CircleCheck className="size-4 shrink-0" aria-hidden />
        {t("settings.pay.jobActions.standardStatus")}
      </span>
    );
  }
  if (isConfigured) return null;
  return (
    <span className="flex items-center gap-1.5 text-footnote text-warning">
      <CircleAlert className="size-4 shrink-0" aria-hidden />
      {t("settings.pay.setup.requiredBadge")}
    </span>
  );
}
