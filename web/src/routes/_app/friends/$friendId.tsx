import { createFileRoute } from "@tanstack/react-router";
import { FriendRoute } from "@/features/friends/FriendsLayout";

/** `date` (yyyy-MM-dd) opens the friend's calendar on that shift's month, as a chat's shift preview does. */
export const Route = createFileRoute("/_app/friends/$friendId")({
  validateSearch: (search: Record<string, unknown>): { date?: string } =>
    typeof search.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search.date) ? { date: search.date } : {},
  component: Friend,
});

function Friend() {
  const { friendId } = Route.useParams();
  const { date } = Route.useSearch();
  return <FriendRoute friendId={friendId} date={date} />;
}
