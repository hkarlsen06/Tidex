import { createFileRoute } from "@tanstack/react-router";
import { FeedbackScreen } from "@/features/settings/FeedbackScreen";

export const Route = createFileRoute("/_app/settings/feedback")({ component: FeedbackScreen });
