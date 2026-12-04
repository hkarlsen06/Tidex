// web has no @types/bun; this types the little of `bun test` the parser tests use.
declare module "bun:test" {
  type Matchers = {
    toBe(expected: unknown): void;
    toEqual(expected: unknown): void;
    toBeNull(): void;
    toHaveLength(length: number): void;
  };
  export function test(name: string, run: () => void | Promise<void>): void;
  export function describe(name: string, run: () => void): void;
  export function expect(actual: unknown): Matchers & { not: Matchers };
}
