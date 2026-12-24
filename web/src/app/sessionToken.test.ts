import { expect, test } from "bun:test";
import { tokenWhenReachable } from "./sessionToken";

const offline = Object.assign(new Error("Network request failed while offline."), { code: "clerk_offline" });
const now = { superseded: () => false, wait: async () => {} };

test("a token that can't be fetched offline is waited for, never reported as a lost session", async () => {
  const answers: (string | Error)[] = [offline, offline, "token"];
  const fetchToken = async () => {
    const next = answers.shift()!;
    if (next instanceof Error) throw next;
    return next;
  };
  expect(await tokenWhenReachable(fetchToken, now)).toBe("token");
});

test("Clerk saying there is no session ends it", async () => {
  expect(await tokenWhenReachable(async () => null, now)).toBeNull();
  const revoked = Object.assign(new Error("Session not found"), { status: 404 });
  expect(
    await tokenWhenReachable(async () => {
      throw revoked;
    }, now),
  ).toBeNull();
});

test("a fetcher Convex has replaced stops asking", async () => {
  let tries = 0;
  const result = await tokenWhenReachable(
    async () => {
      tries += 1;
      throw offline;
    },
    { superseded: () => tries >= 2, wait: async () => {} },
  );
  expect([result, tries]).toEqual([null, 2]);
});
