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

const uploaded = (id: string) => ({ attachment_id: id, storage_id: id as never, mime_type: "image/jpeg", byte_size: 1, width: 1, height: 1 });

test("a picture drawn with the sender's pay goes out redrawn without it, uploaded again", async () => {
  const withoutPay = new Blob(["no pay"]);
  outbox.add({
    ...pending("alice", "c3"),
    images: [
      {
        preview: "blob:card",
        width: 1,
        height: 1,
        blob: new Blob(["pay"]),
        uploaded: uploaded("card"),
        withoutEarnings: async () => ({ blob: withoutPay, width: 2, height: 2, mimeType: "image/jpeg" }),
      },
      { preview: "blob:photo", width: 1, height: 1, blob: new Blob(["photo"]), uploaded: uploaded("photo") },
    ],
  });
  expect(await outbox.dropEarnings("c3")).toBe(true);
  const [card, photo] = outbox.get("c3")!.images;
  expect(card!.blob).toBe(withoutPay);
  expect(card!.uploaded).toBeUndefined();
  expect(card!.withoutEarnings).toBeUndefined();
  expect(photo!.uploaded?.attachment_id).toBe("photo");
  outbox.clear();
});

test("a pay picture that can't be redrawn stays as it was, so the message can't go", async () => {
  const image = { preview: "blob:card", width: 1, height: 1, blob: new Blob(["pay"]), withoutEarnings: async () => null };
  outbox.add({ ...pending("alice", "c4"), images: [image] });
  expect(await outbox.dropEarnings("c4")).toBe(false);
  expect(outbox.get("c4")!.images[0]).toBe(image);
  outbox.clear();
});
