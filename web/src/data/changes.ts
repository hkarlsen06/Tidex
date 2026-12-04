/**
 * The columns of an edit that differ from the row the person edited, so a retry on the
 * server's newer row reasserts only their own changes and keeps what another device changed.
 * A bare `{ id, revision }` has no columns to compare, so everything is kept.
 */
export function onlyChanges(current: object, set: object, clear: readonly string[] = []) {
  const row = current as Record<string, unknown>;
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  return {
    set: Object.fromEntries(Object.entries(set).filter(([k, v]) => v !== undefined && !same(v, row[k]))),
    clear: clear.filter((k) => row[k] !== undefined),
  };
}
