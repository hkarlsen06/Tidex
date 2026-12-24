import { createFileRoute } from "@tanstack/react-router";
import { PaySettingsPage } from "@/features/pay";
import { isRealDate } from "@/features/schedule/linkSearch";

export const Route = createFileRoute("/_app/settings/jobs/$jobId")({
  // The work date a shift or payout was priced on; the page opens on its rates (PaySettingsSheet's workDate).
  validateSearch: (search: Record<string, unknown>): { date?: string } => ({
    date: isRealDate(search.date) ? search.date : undefined,
  }),
  component: function JobPaySettingsRoute() {
    const { jobId } = Route.useParams();
    const { date } = Route.useSearch();
    return <PaySettingsPage jobId={jobId} workDate={date} />;
  },
});
