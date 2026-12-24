/**
 * Whether the newest message is an arrival: sent later than every one seen before. Deleting the
 * newest puts an older message back on top, which is no news. Times are the server's ISO strings;
 * `seen` is null before the first look.
 */
export function noteNewest(seen: string | null, at: string): { arrived: boolean; seen: string } {
  const later = seen === null || at > seen;
  return { arrived: later && seen !== null, seen: later ? at : seen };
}
