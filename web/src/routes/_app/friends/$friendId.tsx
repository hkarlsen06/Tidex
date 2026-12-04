import { createFileRoute } from "@tanstack/react-router";
import { FriendRoute } from "@/features/friends/FriendsLayout";
import { linkDates } from "@/features/schedule/linkSearch";

/**
 * `date` (yyyy-MM-dd) opens the friend's calendar on that shift's month, as a chat's shift preview does.
 * `dates` (comma-separated) does the same for the first, and lights them, as a shared_shift push does.
 */
export const Route = createFileRoute("/_app/friends/$friendId")({
  validateSearch: (search: Record<string, unknown>): { date?: string; dates?: string[] } => {
    const dates = linkDates(search.dates);
    return {
      ...(typeof search.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search.date) ? { date: search.date } : {}),
      ...(dates.length > 0 ? { dates } : {}),
    };
  },
  component: Friend,
});

function Friend() {
  const { friendId } = Route.useParams();
  const { date, dates } = Route.useSearch();
  return <FriendRoute friendId={friendId} date={date} dates={dates} />;
}
