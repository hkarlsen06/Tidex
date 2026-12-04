import { afterEach, expect, jest, test } from "bun:test";
import { acquire, clearAttachmentCache } from "./attachmentCache";

const bytes = (type = "image/jpeg") => Promise.resolve({ bytes: new Uint8Array([1, 2, 3]).buffer, type });

afterEach(() => {
  clearAttachmentCache();
  jest.useRealTimers();
});

test("two views of one image share a single fetch", async () => {
  let calls = 0;
  const fetchBytes = () => (calls++, bytes());
  const [a, b] = await Promise.all([acquire("a1", fetchBytes).url, acquire("a1", fetchBytes).url]);
  expect(calls).toBe(1);
  expect(a).toBe(b);
  expect(a).toStartWith("blob:");
});

test("an image the server refuses has no URL", async () => {
  expect(await acquire("a2", () => Promise.resolve(null)).url).toBeNull();
});

test("a failed fetch is asked again on the next view", async () => {
  await acquire("a3", () => Promise.reject(new Error("offline"))).url.catch(() => {});
  expect(await acquire("a3", () => bytes()).url).toStartWith("blob:");
});

test("ending the session drops the cached image, so it is fetched again", async () => {
  const hold = acquire("a4", () => bytes());
  const first = await hold.url;
  hold.release();
  clearAttachmentCache();
  const second = await acquire("a4", () => bytes()).url;
  expect(second).not.toBe(first);
});

test("a view from before the session ended can't drop the image a newer view still shows", async () => {
  jest.useFakeTimers();
  const old = acquire("a5", () => bytes());
  await old.url;
  clearAttachmentCache();
  let calls = 0;
  const shown = acquire("a5", () => (calls++, bytes()));
  const url = await shown.url;
  old.release();
  jest.advanceTimersByTime(120_000);
  expect(await acquire("a5", () => (calls++, bytes())).url).toBe(url);
  expect(calls).toBe(1);
});
