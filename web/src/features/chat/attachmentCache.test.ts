import { afterEach, expect, test } from "bun:test";
import { acquire, clearAttachmentCache, release } from "./attachmentCache";

const bytes = (type = "image/jpeg") => Promise.resolve({ bytes: new Uint8Array([1, 2, 3]).buffer, type });

afterEach(clearAttachmentCache);

test("two views of one image share a single fetch", async () => {
  let calls = 0;
  const fetchBytes = () => (calls++, bytes());
  const [a, b] = await Promise.all([acquire("a1", fetchBytes), acquire("a1", fetchBytes)]);
  expect(calls).toBe(1);
  expect(a).toBe(b);
  expect(a).toStartWith("blob:");
});

test("an image the server refuses has no URL", async () => {
  expect(await acquire("a2", () => Promise.resolve(null))).toBeNull();
});

test("a failed fetch is asked again on the next view", async () => {
  await acquire("a3", () => Promise.reject(new Error("offline"))).catch(() => {});
  expect(await acquire("a3", () => bytes())).toStartWith("blob:");
});

test("ending the session drops the cached image, so it is fetched again", async () => {
  const first = await acquire("a4", () => bytes());
  release("a4");
  clearAttachmentCache();
  const second = await acquire("a4", () => bytes());
  expect(second).not.toBe(first);
});
