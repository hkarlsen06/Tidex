// The live friend list and the shared_shift_added push can both announce a friend's new shift.
// Whichever reaches the app first announces it. The two meet on the shift's ID, because a
// friend can add two shifts on one day.

/** The friend list as last seen: the window asked for, each sharer's shifts in it and who the viewer had blocked. */
export type ShareSnapshot<S> = {
  from: string;
  to: string;
  shifts: ReadonlyMap<string, ReadonlyMap<string, S>>;
  blocked: ReadonlySet<string>;
};

const DAY_MS = 86_400_000;

/**
 * What the live list says is new about a sharer since `before`: that they started sharing, or the
 * shifts they added. Unblocking a sharer is not a start. The server widens the window to whole ISO
 * weeks, and a shift that only came into view when those weeks moved was not added.
 */
export function shareChange<S extends { id: string; shift_date: string }>(
  before: ShareSnapshot<S>,
  friendId: string,
  now: ReadonlyMap<string, S>,
): "started" | S[] {
  const earlier = before.shifts.get(friendId);
  if (!earlier) return before.blocked.has(friendId) ? [] : "started";
  const shifted = (date: string, toDay: number) => {
    const time = Date.parse(`${date}T00:00:00Z`);
    const weekday = (new Date(time).getUTCDay() + 6) % 7;
    return new Date(time + (toDay - weekday) * DAY_MS).toISOString().slice(0, 10);
  };
  const from = shifted(before.from, 0);
  const to = shifted(before.to, 6);
  return [...now.values()].filter((s) => !earlier.has(s.id) && s.shift_date >= from && s.shift_date <= to);
}

export function createShiftNotices() {
  const announced = new Set<string>();

  /** Records the shifts and returns the IDs nothing had announced. */
  function announce(friendId: string, shiftIds: readonly string[]) {
    return shiftIds.filter((id) => {
      const key = `${friendId}:${id}`;
      const news = !announced.has(key);
      announced.add(key);
      return news;
    });
  }

  return {
    /** Of the shifts the live list just gained, those no push has announced. */
    live<S extends { id: string }>(friendId: string, added: readonly S[]): S[] {
      const news = new Set(announce(friendId, added.map((s) => s.id)));
      return added.filter((s) => news.has(s.id));
    },
    /** Whether a push about these shifts says more than the live list did. A push that lists no shifts always does. */
    push(friendId: string, shiftIds: readonly string[]): boolean {
      return announce(friendId, shiftIds).length > 0 || shiftIds.length === 0;
    },
  };
}
