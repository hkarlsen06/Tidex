import { createFileRoute } from "@tanstack/react-router";
import { type StatsSearch, statsSearch } from "@/features/admin/Stats";
import { Users } from "@/features/admin/Users";

export const Route = createFileRoute("/_app/settings/admin/users")({
  validateSearch: (search: Record<string, unknown>): { user?: string; since?: string } & StatsSearch => ({
    user: typeof search.user === "string" ? search.user : undefined,
    since: typeof search.since === "string" ? search.since : undefined,
    // The stat a user was opened from, so Back returns to it.
    ...statsSearch(search),
  }),
  component: Users,
});
