import { createFileRoute } from "@tanstack/react-router";
import { FriendRoute } from "@/features/friends/FriendsLayout";

export const Route = createFileRoute("/_app/friends/$friendId")({ component: Friend });

function Friend() {
  const { friendId } = Route.useParams();
  return <FriendRoute friendId={friendId} />;
}
