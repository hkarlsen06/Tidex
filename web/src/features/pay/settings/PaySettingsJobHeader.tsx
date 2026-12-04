import { CircleAlert, CircleCheck } from "lucide-react";
import { t } from "@/i18n";
import { JOB_BADGE_FALLBACK, JobBadge, parseJobColor } from "@/ui/JobColor";

/** The job's name on its color, with a status line for the default or unfinished job (PaySettingsJobHeader.swift). */
export function PaySettingsJobHeader({
  name,
  color,
  isDefault,
  isConfigured,
}: {
  name: string | null | undefined;
  color: string | null | undefined;
  isDefault: boolean;
  isConfigured: boolean;
}) {
  if (!name) return null;
  return (
    <div className="flex w-full flex-col items-start gap-2">
      <JobBadge color={parseJobColor(color) ?? JOB_BADGE_FALLBACK} className="text-title2">
        {name}
      </JobBadge>
      {isDefault ? (
        <p className="flex items-center gap-1.5 text-footnote text-link">
          <CircleCheck className="size-4 shrink-0" aria-hidden />
          {t("settings.pay.jobActions.standardStatus")}
        </p>
      ) : (
        !isConfigured && (
          <p className="flex items-center gap-1.5 text-footnote text-warning">
            <CircleAlert className="size-4 shrink-0" aria-hidden />
            {t("settings.pay.setup.requiredBadge")}
          </p>
        )
      )}
    </div>
  );
}
