import { sharedImageTab } from "@/app/storage";

// The image another app shared to Tidex (Web Share Target). public/share-sw.js answers the share's POST
// by storing the file under a new id and sending the browser to /share?id=<id>. The tab that lands there
// takes the id, so the same address opened again from the browser's history finds nothing. The first
// account signed in in that tab gets the image. The cache name, the key prefix and X-Shared-At must match
// public/share-sw.js.

const CACHE = "tidex-shared-image";
const PREFIX = "/shared-image/";
const SHARED_AT = "X-Shared-At";
const TAKEN = "X-Taken";
// The Clerk user the image went to.
const OWNER = "X-Owner";
// On a shared computer the first account signed in in the tab may be the next person there, also in the
// tab reopened from the browser's history. So the image waits only long enough to sign in or sign up.
const UNCLAIMED_MS = 5 * 60_000;
// Long enough for a new account's onboarding, and a limit for tabs closed before sending.
const CLAIMED_MS = 24 * 60 * 60_000;
const ID = /^[0-9a-f-]{36}$/;

/** Registers public/share-sw.js for the share's POST. Call once at startup. */
export function startShareWorker() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker
    .register("/share-sw.js", { scope: "/share-target" })
    .catch((error: unknown) => console.warn("Share worker registration failed", error));
}

// One step at a time, so a read waits for the take and the hand-over queued before it.
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(fallback: T, task: (cache: Cache) => Promise<T>): Promise<T> {
  const run = queue.then(async () => task(await caches.open(CACHE))).catch(() => fallback);
  queue = run;
  return run;
}

const expired = (entry: Response) =>
  !(Date.now() - Number(entry.headers.get(SHARED_AT)) < (entry.headers.has(OWNER) ? CLAIMED_MS : UNCLAIMED_MS));

async function mark(cache: Cache, id: string, entry: Response, header: string, value: string) {
  const headers = new Headers(entry.headers);
  headers.set(header, value);
  await cache.put(PREFIX + id, new Response(await entry.blob(), { headers }));
}

/** Takes the share this page load arrived with for this tab. Call once at startup, before the router reads the address. */
export async function takeSharedImage() {
  const url = new URL(location.href);
  const id = url.searchParams.get("id");
  if (url.pathname !== "/share" || id === null) return;
  url.searchParams.delete("id");
  history.replaceState(history.state, "", url.pathname + url.search + url.hash);
  if (!ID.test(id)) return;
  await inTurn(undefined, async (cache) => {
    const entry = await cache.match(PREFIX + id);
    if (entry === undefined || entry.headers.has(TAKEN) || expired(entry)) return;
    await mark(cache, id, entry, TAKEN, "1");
    const previous = sharedImageTab.get();
    if (previous !== null && previous !== id) await cache.delete(PREFIX + previous);
    sharedImageTab.set(id);
  });
}

/**
 * Gives this tab's share to `userId` when nobody has it yet, and drops the shares nobody may see any
 * more: expired ones and ones that went to someone other than `userId`. Call with each change of the
 * signed-in Clerk user, null when signed out.
 */
export function settleSharedImages(userId: string | null): Promise<void> {
  return inTurn(undefined, async (cache) => {
    for (const request of await cache.keys()) {
      const entry = await cache.match(request);
      const owner = entry?.headers.get(OWNER) ?? null;
      if (entry === undefined || expired(entry) || (owner !== null && owner !== userId)) await cache.delete(request);
    }
    const id = sharedImageTab.get();
    if (id === null) return;
    const entry = await cache.match(PREFIX + id);
    if (entry === undefined) sharedImageTab.set(null);
    else if (userId !== null && !entry.headers.has(OWNER)) await mark(cache, id, entry, OWNER, userId);
  });
}

/** The image shared in this tab that went to `userId`, or null. */
export function readSharedImage(userId: string): Promise<Blob | null> {
  return inTurn(null, async (cache) => {
    const id = sharedImageTab.get();
    const entry = id === null ? undefined : await cache.match(PREFIX + id);
    if (entry === undefined || expired(entry) || entry.headers.get(OWNER) !== userId) return null;
    return await entry.blob();
  });
}

/** Drops this tab's share once it is sent or cancelled. Other tabs keep theirs. */
export function discardSharedImage(): Promise<void> {
  return inTurn(undefined, async (cache) => {
    const id = sharedImageTab.get();
    sharedImageTab.set(null);
    if (id !== null) await cache.delete(PREFIX + id);
  });
}
