import { createFileRoute } from "@tanstack/react-router";
import { isValidRange } from "@/features/data/period";
import { DataScreen } from "@/features/data/DataScreen";

// Stats links here with the month it shows, as ?from=YYYY-MM-DD&to=YYYY-MM-DD.
export const Route = createFileRoute("/_app/settings/data")({
  validateSearch: (search: Record<string, unknown>): { from?: string; to?: string } => ({
    from: typeof search.from === "string" ? search.from : undefined,
    to: typeof search.to === "string" ? search.to : undefined,
  }),
  component: DataRoute,
});

function DataRoute() {
  const { from, to } = Route.useSearch();
  const range = from !== undefined && to !== undefined && isValidRange({ from, to }) ? { from, to } : undefined;
  return <DataScreen key={range ? `${range.from}|${range.to}` : "default"} initialRange={range} />;
}
