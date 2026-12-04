import { createFileRoute } from "@tanstack/react-router";
import { FeedbackInbox } from "@/features/admin/Feedback";

export const Route = createFileRoute("/_app/settings/admin/feedback")({ component: FeedbackInbox });
