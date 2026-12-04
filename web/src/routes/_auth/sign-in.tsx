import { createFileRoute } from "@tanstack/react-router";
import { SignIn } from "@/features/auth/SignIn";

export const Route = createFileRoute("/_auth/sign-in")({ component: SignIn });
