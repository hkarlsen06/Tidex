/**
 * The columns of an edit that differ from the row the person edited, so a retry on the
 * server's newer row reasserts only their own changes and keeps what another device changed.
 * A bare `{ id, revision }` has no columns to compare, so everything is kept.
 */
export function onlyChanges(current: object, set: object, clear: readonly string[] = []) {
  const row = current as Record<string, unknown>;
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  // A bare version says nothing about the columns, so only a full row can show one is already empty.
  const full = Object.keys(row).some((k) => k !== "id" && k !== "revision");
  return {
    set: Object.fromEntries(Object.entries(set).filter(([k, v]) => v !== undefined && !same(v, row[k]))),
    clear: full ? clear.filter((k) => row[k] != null) : [...clear],
  };
}
