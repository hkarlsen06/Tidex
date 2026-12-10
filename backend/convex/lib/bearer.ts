/**
 * True when `authorization` is `Bearer <expected>`. Both sides are hashed first, so the
 * comparison takes the same time whatever the header holds. An unset `expected` matches nothing.
 */
export async function bearerMatches(expected: string | undefined, authorization: string | null): Promise<boolean> {
  if (!expected) return false;
  const digest = async (value: string) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  const [want, got] = await Promise.all([digest(`Bearer ${expected}`), digest(authorization ?? "")]);
  let difference = 0;
  for (let i = 0; i < want.length; i++) difference |= want[i] ^ got[i];
  return difference === 0;
}
