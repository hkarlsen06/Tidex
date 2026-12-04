import { expect, test } from "bun:test";
import { outbox, type PendingMessage, visiblePending } from "./outbox";

const pending = (user_id: string, client_id: string): PendingMessage => ({
  client_id,
  user_id,
  thread_id: "t",
  body: "hi",
  reply_to_message_id: null,
  images: [],
  created_at: "2026-12-01T10:00:00.000Z",
  status: "failed",
  attempts: 0,
});

test("a failed send shows only for the account that wrote it", () => {
  const all = [pending("alice", "c1"), pending("bob", "c2")];
  expect(visiblePending(all, "t", "bob").map((m) => m.client_id)).toEqual(["c2"]);
  expect(visiblePending(all, "other", "alice")).toEqual([]);
});

test("ending the session drops every unsent message", () => {
  outbox.add(pending("alice", "c1"));
  outbox.clear();
  expect(outbox.get("c1")).toBeUndefined();
});
