import { createFileRoute } from "@tanstack/react-router";
import { type StatsSearch, statsSearch, Stats } from "@/features/admin/Stats";

export const Route = createFileRoute("/_app/settings/admin/stats")({
  validateSearch: (search: Record<string, unknown>): StatsSearch => statsSearch(search),
  component: Stats,
});
