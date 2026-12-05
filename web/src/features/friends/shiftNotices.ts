// The live friend list and the shared_shift_added push can both announce a friend's new shift.
// Whichever reaches the app first announces it. The two meet on the shift's ID, because a
// friend can add two shifts on one day.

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
