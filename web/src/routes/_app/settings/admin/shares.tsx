import { createFileRoute } from "@tanstack/react-router";
import { Shares } from "@/features/admin/Shares";

export const Route = createFileRoute("/_app/settings/admin/shares")({
  validateSearch: (search: Record<string, unknown>): { q?: string } => ({
    q: typeof search.q === "string" ? search.q : undefined,
  }),
  component: Shares,
});
