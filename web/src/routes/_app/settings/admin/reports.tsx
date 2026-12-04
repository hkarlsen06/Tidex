import { createFileRoute } from "@tanstack/react-router";
import { Reports } from "@/features/admin/Reports";

export const Route = createFileRoute("/_app/settings/admin/reports")({
  validateSearch: (search: Record<string, unknown>): { reportId?: string } => ({
    reportId: typeof search.reportId === "string" ? search.reportId : undefined,
  }),
  component: Reports,
});
