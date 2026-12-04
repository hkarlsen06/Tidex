import { useNavigate } from "@tanstack/react-router";
import { Check, PlusCircle, Settings } from "lucide-react";
import type { JobRow } from "@/data/reads";
import { t } from "@/i18n";
import { cn, JobColorDot, Sheet } from "@/ui";

/** JobChooserSheet: the active jobs, with the default and unfinished pay setup marked, and the way on to adding a job or the pay settings. */
export function JobPickerSheet({
  open,
  onOpenChange,
  jobs,
  configured,
  selectedId,
  onSelect,
  onAddJob,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  jobs: readonly JobRow[];
  configured: ReadonlySet<string>;
  selectedId: string | null;
  onSelect: (job: JobRow) => void;
  onAddJob: () => void;
}) {
  const navigate = useNavigate();
  const toJobs = () => {
    onOpenChange(false);
    void navigate({ to: "/settings/jobs" });
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange} size="sm" title={t("settings.pay.choose_job.title")}>
      <ul className="overflow-hidden rounded-lg bg-surface [&>li:not(:last-child)]:border-b [&>li:not(:last-child)]:border-separator">
        {jobs.map((job) => (
          <li key={job.id}>
            <button
              type="button"
              aria-pressed={job.id === selectedId}
              onClick={() => onSelect(job)}
              className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-start hover:bg-surface-2/60"
            >
              <JobColorDot color={job.color} />
              <span className="min-w-0 flex-1 truncate text-body text-text">{job.name}</span>
              {job.is_default && <Badge tone="brand">{t("settings.pay.choose_job.default_badge")}</Badge>}
              {!configured.has(job.id) && <Badge tone="warning">{t("settings.pay.setup.requiredBadge")}</Badge>}
              {job.id === selectedId && <Check className="size-5 shrink-0 text-link" aria-hidden />}
            </button>
          </li>
        ))}
        <li>
          <button type="button" onClick={onAddJob} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-start hover:bg-surface-2/60">
            <PlusCircle className="size-5 shrink-0 text-link" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-body text-link">{t("settings.pay.add_job.cta")}</span>
          </button>
        </li>
        <li>
          <button type="button" onClick={toJobs} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-start hover:bg-surface-2/60">
            <Settings className="size-5 shrink-0 text-text-2" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-body text-text">{t("settings.menu.pay.label")}</span>
          </button>
        </li>
      </ul>
    </Sheet>
  );
}

function Badge({ tone, children }: { tone: "brand" | "warning"; children: string }) {
  return (
    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-caption font-semibold", tone === "brand" ? "bg-brand/10 text-link" : "bg-warning/12 text-warning")}>
      {children}
    </span>
  );
}
