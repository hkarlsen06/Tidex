import { createFileRoute } from "@tanstack/react-router";
import { PostAuthOnboarding } from "@/features/onboarding/PostAuth";

/** Setup after sign-up (gate kind "onboarding"): purpose, job, wage, result. */
export const Route = createFileRoute("/onboarding")({ component: PostAuthOnboarding });
