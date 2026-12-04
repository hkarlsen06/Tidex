import { afterEach, expect, test } from "bun:test";
import { getClerkUser } from "../convex/lib/clerk";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function answer(...statuses: number[]) {
  const calls: string[] = [];
  globalThis.fetch = (async (url: string) => {
    calls.push(url);
    const status = statuses[calls.length - 1] ?? 500;
    return new Response(status === 200 ? JSON.stringify({ id: "user_1" }) : "", {
      status,
      headers: status === 429 ? { "retry-after": "0" } : {},
    });
  }) as unknown as typeof fetch;
  return calls;
}

test("a sign-in that meets Clerk's rate limit waits and gets the user", async () => {
  process.env.CLERK_SECRET_KEY = "sk_test";
  const calls = answer(429, 429, 200);
  expect((await getClerkUser("user_1")).id).toBe("user_1");
  expect(calls.length).toBe(3);
});

test("a rate limit that outlasts the retries still fails, and other errors fail at once", async () => {
  process.env.CLERK_SECRET_KEY = "sk_test";
  const limited = answer(429, 429, 429, 200);
  await expect(getClerkUser("user_1")).rejects.toThrow("failed with 429");
  expect(limited.length).toBe(3);
  const broken = answer(500, 200);
  await expect(getClerkUser("user_1")).rejects.toThrow("failed with 500");
  expect(broken.length).toBe(1);
});
