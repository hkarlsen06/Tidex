type Row = Record<string, unknown>;

/** A `ctx.db` over in-memory tables, for handlers whose test rows would not pass the schema. */
export function fakeDb(tables: Record<string, Row[]>) {
  return {
    query(table: string) {
      let rows = tables[table] ?? [];
      const keep = (test: (row: Row) => boolean) => { rows = rows.filter(test); };
      const index = {
        eq(field: string, value: unknown) { keep((r) => r[field] === value); return index; },
        gte(field: string, value: string) { keep((r) => (r[field] as string) >= value); return index; },
        lte(field: string, value: string) { keep((r) => (r[field] as string) <= value); return index; },
      };
      const query = {
        withIndex(_name: string, range?: (q: typeof index) => unknown) { range?.(index); return query; },
        order(direction: string) { if (direction === "desc") rows = rows.toReversed(); return query; },
        filter(predicate: (q: { field(key: string): unknown; eq(a: unknown, b: unknown): boolean }) => boolean) {
          keep((r) => predicate({ field: (key) => r[key], eq: (a, b) => a === b }));
          return query;
        },
        async *[Symbol.asyncIterator]() { yield* rows; },
        collect: async () => rows,
        take: async (limit: number) => rows.slice(0, limit),
        unique: async () => rows[0] ?? null,
        first: async () => rows[0] ?? null,
      };
      return query;
    },
    async insert(table: string, row: Row) {
      const _id = `${table}-${tables[table].length}`;
      tables[table].push({ ...row, _id });
      return _id;
    },
    get: async (id: string) => Object.values(tables).flat().find((row) => row._id === id) ?? null,
  };
}
