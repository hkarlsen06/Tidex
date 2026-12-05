import { afterAll, afterEach, expect, setSystemTime, test } from "bun:test";
import { readSharedImage, settleSharedImages, takeSharedImage } from "./sharedImage";

// public/share-sw.js and the app, with one Cache API store for the browser and a sessionStorage per tab.

const ORIGIN = "https://app.tidex.no";
const path = (key: RequestInfo | URL) => new URL(typeof key === "string" ? key : key instanceof URL ? key.href : key.url, ORIGIN).pathname;

class FakeCache {
  entries = new Map<string, Response>();
  async match(key: RequestInfo | URL) {
    return this.entries.get(path(key))?.clone();
  }
  async put(key: RequestInfo | URL, response: Response) {
    this.entries.set(path(key), response);
  }
  async delete(key: RequestInfo | URL) {
    return this.entries.delete(path(key));
  }
  async keys() {
    return [...this.entries.keys()].map((key) => new Request(ORIGIN + key));
  }
}

class FakeStorage {
  items = new Map<string, string>();
  getItem = (key: string) => this.items.get(key) ?? null;
  setItem = (key: string, value: string) => void this.items.set(key, value);
  removeItem = (key: string) => void this.items.delete(key);
}

const cache = new FakeCache();
const location = { href: `${ORIGIN}/` };
let onFetch: (event: { request: Request; respondWith(response: Promise<Response>): void }) => void;
const browser = {
  caches: { open: async () => cache },
  location,
  history: { state: null, replaceState: (_: unknown, __: string, url: string) => void (location.href = ORIGIN + url) },
  self: { location: { origin: ORIGIN }, addEventListener: (type: string, listener: typeof onFetch) => type === "fetch" && (onFetch = listener) },
  sessionStorage: undefined,
};
const before = Object.fromEntries(Object.keys(browser).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
Object.assign(globalThis, browser);
await import(new URL("../../../public/share-sw.js", import.meta.url).href);

afterEach(() => {
  cache.entries.clear();
  setSystemTime();
});

// Other test files run in this process.
afterAll(() => {
  for (const [key, descriptor] of Object.entries(before)) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete (globalThis as Record<string, unknown>)[key];
  }
});

/** Another app shares a photo to Tidex. Returns the address the worker sends the browser to. */
async function share() {
  const form = new FormData();
  form.append("image", new File([new Uint8Array([1, 2, 3])], "photo.png", { type: "image/png" }));
  let response: Promise<Response> | undefined;
  onFetch({ request: new Request(`${ORIGIN}/share-target`, { method: "POST", body: form }), respondWith: (r) => (response = r) });
  return (await response!).headers.get("Location")!;
}

/** A tab with its own sessionStorage. Each tab has its own copy of the app, so each step finishes before the next tab's. */
function tab() {
  const storage = new FakeStorage();
  const focus = () => Object.assign(globalThis, { sessionStorage: storage });
  return {
    async open(href: string) {
      focus();
      location.href = href;
      await takeSharedImage();
    },
    async signedIn(userId: string | null) {
      focus();
      await settleSharedImages(userId);
    },
    async read(userId: string) {
      focus();
      return await readSharedImage(userId);
    },
  };
}

test("a photo shared while signed out goes only to the next account signed in in that tab", async () => {
  const address = await share();
  const shared = tab();
  await shared.open(address);
  await shared.signedIn(null);
  expect(location.href).toBe(`${ORIGIN}/share`);

  // Someone else opens the address from the browser's history in another tab.
  const other = tab();
  await other.open(address);
  await other.signedIn("user_bea");
  expect(await other.read("user_bea")).toBeNull();

  await shared.signedIn("user_ada");
  expect(await shared.read("user_ada")).not.toBeNull();
  expect(await shared.read("user_bea")).toBeNull();

  // Ada logs out and Bea logs in. The photo went to Ada, so it goes.
  await shared.signedIn(null);
  await shared.signedIn("user_bea");
  expect(await shared.read("user_bea")).toBeNull();
  expect(cache.entries.size).toBe(0);
});

test("a shared photo nobody sent or cancelled expires", async () => {
  const start = Date.now();
  setSystemTime(start);
  const first = tab();
  await first.open(await share());
  await first.signedIn("user_ada");
  setSystemTime(start + 14 * 60_000);
  expect(await first.read("user_ada")).not.toBeNull();
  setSystemTime(start + 15 * 60_000);
  expect(await first.read("user_ada")).toBeNull();

  // Not yet taken by a tab, and so dropped by the next sign-in anywhere.
  setSystemTime(start);
  const late = await share();
  setSystemTime(start + 16 * 60_000);
  await first.signedIn("user_ada");
  expect(cache.entries.size).toBe(0);
  const second = tab();
  await second.open(late);
  await second.signedIn("user_ada");
  expect(await second.read("user_ada")).toBeNull();
});
