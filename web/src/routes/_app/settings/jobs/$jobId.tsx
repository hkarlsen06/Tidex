import { createFileRoute } from "@tanstack/react-router";
import { PaySettingsPage } from "@/features/pay";

export const Route = createFileRoute("/_app/settings/jobs/$jobId")({
  component: function JobPaySettingsRoute() {
    const { jobId } = Route.useParams();
    return <PaySettingsPage jobId={jobId} />;
  },
});
