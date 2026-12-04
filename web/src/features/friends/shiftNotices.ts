// The live friend list and the shared_shift_added push can both announce a friend's new shifts.
// A push names its batch's dates, not its shifts, so the two meet on the friend and the date.

/** A push goes out 90 s after the friend's last added shift, and each new one pushes it back. */
const PUSH_AFTER_LIVE_MS = 10 * 60_000;
/** How long the live list takes to catch up with a push that reached the app first. */
const LIVE_AFTER_PUSH_MS = 3 * 60_000;

export function createShiftNotices() {
  const liveAt = new Map<string, number>();
  const pushAt = new Map<string, number>();
  const key = (friendId: string, date: string) => `${friendId}:${date}`;
  const within = (at: number | undefined, now: number, ms: number) => at !== undefined && now - at < ms;

  return {
    /** Of the shifts the live list just gained, those no push has announced. Records them all. */
    live<S extends { shift_date: string }>(friendId: string, added: readonly S[], now = Date.now()): S[] {
      const news = added.filter((s) => !within(pushAt.get(key(friendId, s.shift_date)), now, LIVE_AFTER_PUSH_MS));
      for (const s of added) liveAt.set(key(friendId, s.shift_date), now);
      return news;
    },
    /** Whether a push about shifts on these dates says more than the live list did. Records it when it does. */
    push(friendId: string, dates: readonly string[], now = Date.now()): boolean {
      const news = dates.length === 0 || dates.some((d) => !within(liveAt.get(key(friendId, d)), now, PUSH_AFTER_LIVE_MS));
      if (news) for (const d of dates) pushAt.set(key(friendId, d), now);
      return news;
    },
  };
}

/** The shift dates in a shared-shift push's route, such as /friends/<id>?dates=2026-12-04,2026-12-05. */
export function pushDates(url: string): string[] {
  const dates = new URL(url, "https://app.tidex.no").searchParams.get("dates");
  return dates ? dates.split(",").filter((d) => d !== "") : [];
}
