import { expect, test } from "bun:test";
import { noteNewest } from "./arrival";

const at = (second: number) => `2026-12-01T00:00:0${second}.000Z`;

test("an older message back on top after a delete is not an arrival, the next new one is", () => {
  const first = noteNewest(null, at(2));
  const deleted = noteNewest(first.seen, at(1));
  expect(first.arrived).toBe(false);
  expect(deleted.arrived).toBe(false);
  expect(noteNewest(deleted.seen, at(3)).arrived).toBe(true);
});

test("the first message in an empty thread is an arrival", () => {
  expect(noteNewest(noteNewest(null, "").seen, at(1)).arrived).toBe(true);
});
