import { createFileRoute } from "@tanstack/react-router";
import { ManageJobs } from "@/features/pay";

export const Route = createFileRoute("/_app/settings/jobs/")({ component: ManageJobs });
