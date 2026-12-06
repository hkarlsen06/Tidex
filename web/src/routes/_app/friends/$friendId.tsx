import { createFileRoute } from "@tanstack/react-router";
import { FriendRoute } from "@/features/friends/FriendsLayout";
import { linkDates } from "@/features/schedule/linkSearch";

/**
 * `date` (yyyy-MM-dd) opens the friend's calendar on that shift's month, as a chat's shift preview does.
 * `dates` (comma-separated) does the same for the first, and lights them, as a shared_shift push does.
 * `profile` opens their profile sheet over the calendar, as a card's avatar and the chat header do.
 */
export const Route = createFileRoute("/_app/friends/$friendId")({
  validateSearch: (search: Record<string, unknown>): { date?: string; dates?: string[]; profile?: true } => {
    const dates = linkDates(search.dates);
    return {
      ...(typeof search.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search.date) ? { date: search.date } : {}),
      ...(dates.length > 0 ? { dates } : {}),
      ...(search.profile === true ? { profile: true as const } : {}),
    };
  },
  component: Friend,
});

function Friend() {
  const { friendId } = Route.useParams();
  const { date, dates, profile } = Route.useSearch();
  return <FriendRoute friendId={friendId} date={date} dates={dates} profile={profile} />;
}
