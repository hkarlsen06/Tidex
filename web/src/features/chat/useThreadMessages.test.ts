import { expect, test } from "bun:test";
import { type Message, retainHead } from "./useThreadMessages";

const message = (n: number, revision = 1) => ({ id: `m${String(n).padStart(3, "0")}`, revision }) as Message;
const window = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => message(from + i));

test("a message the head page slides past stays in the thread", () => {
  let seen = retainHead({ threadId: "t", messages: new Map() }, "t", window(1, 50));
  seen = retainHead(seen, "t", window(2, 51));
  expect(seen.messages.has("m001")).toBe(true);
  expect(seen.messages.size).toBe(51);
});

test("a newer revision replaces a retained message and a stale one does not", () => {
  let seen = retainHead({ threadId: "t", messages: new Map() }, "t", [message(1, 3)]);
  seen = retainHead(seen, "t", [message(1, 2)]);
  expect(seen.messages.get("m001")?.revision).toBe(3);
});

test("opening another thread forgets the first thread's messages", () => {
  const seen = retainHead({ threadId: "a", messages: new Map() }, "a", window(1, 3));
  expect(retainHead(seen, "b", window(10, 11)).messages.size).toBe(2);
});
