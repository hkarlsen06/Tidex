import { createFileRoute } from "@tanstack/react-router";
import { Broadcast } from "@/features/admin/Broadcast";

export const Route = createFileRoute("/_app/settings/admin/broadcast")({
  validateSearch: (search: Record<string, unknown>): { to?: string; broadcast?: string } => ({
    to: typeof search.to === "string" ? search.to : undefined,
    broadcast: typeof search.broadcast === "string" ? search.broadcast : undefined,
  }),
  component: Broadcast,
});
