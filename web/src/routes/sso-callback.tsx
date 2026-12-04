import { createFileRoute } from "@tanstack/react-router";
import { SsoCallback } from "@/features/auth/SsoCallback";

export const Route = createFileRoute("/sso-callback")({ component: SsoCallback });
