import { createFileRoute } from "@tanstack/react-router";
import { CalendarImport } from "@/features/calendar/CalendarImport";

export const Route = createFileRoute("/_app/settings/calendar-import")({
  component: CalendarImport,
});
