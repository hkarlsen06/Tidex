import { createFileRoute } from "@tanstack/react-router";
import { FriendsIndex } from "@/features/friends/FriendsLayout";

export const Route = createFileRoute("/_app/friends/")({ component: FriendsIndex });
