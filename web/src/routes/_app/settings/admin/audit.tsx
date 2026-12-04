import { createFileRoute } from "@tanstack/react-router";
import { AuditLog } from "@/features/admin/AuditLog";

export const Route = createFileRoute("/_app/settings/admin/audit")({
  validateSearch: (search: Record<string, unknown>): { user?: string } => ({
    user: typeof search.user === "string" ? search.user : undefined,
  }),
  component: AuditLog,
});
