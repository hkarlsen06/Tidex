// Chat images as blob URLs. Convex keeps no URL for them: every fetch runs
// messages:attachmentBytes, which checks the thread's access again, so a blocked
// participant has nothing left to open or forward.

export type AttachmentBytes = { bytes: ArrayBuffer; type: string } | null;

type Entry = { url: Promise<string | null>; refs: number; release?: ReturnType<typeof setTimeout> };

/** How long an unused image stays, so scrolling back and reopening the gallery don't refetch. */
const KEEP_MS = 60_000;

const entries = new Map<string, Entry>();

const drop = (id: string, entry: Entry) => {
  if (entries.get(id) === entry) entries.delete(id);
  void entry.url.then((url) => url && URL.revokeObjectURL(url));
};

/** A hold on one image. `release` lets go of exactly the entry `acquire` returned, once. */
export type Hold = { url: Promise<string | null>; release: () => void };

/** The image's blob URL, or null when this user may not read it. */
export function acquire(id: string, fetchBytes: () => Promise<AttachmentBytes>): Hold {
  let entry = entries.get(id);
  if (entry) {
    clearTimeout(entry.release);
    entry.refs += 1;
  } else {
    const created: Entry = {
      refs: 1,
      url: fetchBytes().then(
        (file) => {
          if (file === null) return null;
          const url = URL.createObjectURL(new Blob([file.bytes], { type: file.type }));
          // Cleared while the bytes were on the way.
          if (entries.get(id) !== created) {
            URL.revokeObjectURL(url);
            return null;
          }
          return url;
        },
        (error) => {
          // A failed fetch isn't cached, so the retry asks again.
          if (entries.get(id) === created) entries.delete(id);
          throw error;
        },
      ),
    };
    entry = created;
    entries.set(id, created);
  }
  const held = entry;
  let released = false;
  return {
    url: held.url,
    release: () => {
      // A hold on an entry that was cleared or failed must not count down its replacement.
      if (released || entries.get(id) !== held) return;
      released = true;
      if (--held.refs > 0) return;
      held.release = setTimeout(() => drop(id, held), KEEP_MS);
    },
  };
}

/** Ends the session: no image outlives the account that fetched it. */
export function clearAttachmentCache() {
  for (const [id, entry] of entries) {
    clearTimeout(entry.release);
    drop(id, entry);
  }
}
