import { createFileRoute } from "@tanstack/react-router";
import { parseScheduleSearch } from "@/features/schedule/linkSearch";
import { ScheduleScreen } from "@/features/schedule/ScheduleScreen";

export const Route = createFileRoute("/_app/schedule")({
  validateSearch: parseScheduleSearch,
  component: Schedule,
});

function Schedule() {
  return <ScheduleScreen link={Route.useSearch()} />;
}
