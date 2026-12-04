import { createFileRoute } from "@tanstack/react-router";
import { Users } from "@/features/admin/Users";

export const Route = createFileRoute("/_app/settings/admin/users")({
  validateSearch: (search: Record<string, unknown>): { user?: string; since?: string } => ({
    user: typeof search.user === "string" ? search.user : undefined,
    since: typeof search.since === "string" ? search.since : undefined,
  }),
  component: Users,
});
