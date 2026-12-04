import { createFileRoute } from "@tanstack/react-router";
import { FriendsLayout } from "@/features/friends/FriendsLayout";

/** Friends: the list, with a friend's profile or a chat beside it on wide screens. */
export const Route = createFileRoute("/_app/friends")({ component: FriendsLayout });
