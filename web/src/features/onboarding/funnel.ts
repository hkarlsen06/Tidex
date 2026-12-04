// OnboardingFunnelRecorder on iOS, with the same localStorage keys and rules: the first time
// a step is reached wins, pre-auth pages go out at once under a random install id and again
// with the user's first post-auth step, and a failed send stays pending for the next one.
// Unlike iOS, a signed-in step waits under its own account, so it never goes out as the next
// one to sign in on this browser.

/** Pre-auth pages, for whichever account records a step next. Plus ".<user id>": that account's steps. */
const PENDING = "onboardingFunnel.pendingSteps";
const SENT = "onboardingFunnel.sentSteps.";
const INSTALL_ID = "onboardingFunnel.installId";
const ANONYMOUS_SENT = "onboardingFunnel.anonymousSentSteps";
const PRE_AUTH = "preauth_";
const FIRST_SHIFT = "first_shift_added";

export type FunnelTransport = {
  /** Records the steps for `userId`, and fails when another account is signed in. */
  send(steps: { step: string; reached_at: string }[], userId: string): Promise<unknown>;
  sendPreAuth(installId: string, step: string, reachedAt: string): Promise<unknown>;
};

type Store = Pick<Storage, "getItem" | "setItem">;

/** How a shift was made, as iOS names it in first_shift_via_<method>. */
export type ShiftCreation = "manual" | "recurring" | "clock" | "calendar_import";

export function createFunnel(store: Store, transport: FunnelTransport) {
  const read = <T>(key: string, fallback: T): T => {
    try {
      const raw = store.getItem(key);
      return raw === null ? fallback : (JSON.parse(raw) as T);
    } catch {
      return fallback;
    }
  };
  const write = (key: string, value: unknown) => {
    try {
      store.setItem(key, JSON.stringify(value));
    } catch {}
  };
  const pendingKey = (userId: string | null) => (userId === null ? PENDING : `${PENDING}.${userId}`);
  const pending = (userId: string | null) => read<Record<string, string>>(pendingKey(userId), {});
  const sentSteps = (userId: string) => new Set(read<string[]>(SENT + userId, []));

  const installId = () => {
    const existing = read<string | null>(INSTALL_ID, null);
    if (existing) return existing;
    const created = crypto.randomUUID();
    write(INSTALL_ID, created);
    return created;
  };

  const addPending = (step: string, userId: string | null) => {
    const steps = pending(userId);
    if (steps[step] || (userId && sentSteps(userId).has(step))) return;
    write(pendingKey(userId), { ...steps, [step]: new Date().toISOString() });
  };

  let sending = false;
  const queued = new Set<string>();
  const sendPending = async (userId: string): Promise<void> => {
    if (sending) {
      queued.add(userId);
      return;
    }
    const shared = pending(null);
    const own = pending(userId);
    const sent = sentSteps(userId);
    // Older builds kept signed-in steps in the shared queue too; nobody can tell whose they were.
    const preAuth = Object.entries(shared).filter(([step]) => step.startsWith(PRE_AUTH));
    const rows = [...preAuth, ...Object.entries(own)]
      .filter(([step]) => !sent.has(step))
      .map(([step, reached_at]) => ({ step, reached_at }));
    const clear = () => {
      for (const [key, snapshot] of [[null, shared], [userId, own]] as const) {
        const steps = pending(key);
        for (const step of Object.keys(snapshot)) delete steps[step];
        write(pendingKey(key), steps);
      }
    };
    if (rows.length === 0) return clear();

    sending = true;
    try {
      await transport.send(rows, userId);
      write(SENT + userId, [...sent, ...rows.map((r) => r.step)]);
      clear();
    } catch {
      // Stays pending; the next step recorded for this account retries it.
    }
    sending = false;
    const next = [...queued];
    queued.clear();
    for (const user of next) await sendPending(user);
  };

  return {
    /** A page reached before sign-in. Pages whose anonymous send failed go out again with the next one. */
    recordPreAuth(page: string) {
      addPending(PRE_AUTH + page, null);
      const anonymous = new Set(read<string[]>(ANONYMOUS_SENT, []));
      const id = installId();
      for (const [step, reachedAt] of Object.entries(pending(null))) {
        if (!step.startsWith(PRE_AUTH) || anonymous.has(step)) continue;
        void transport.sendPreAuth(id, step.slice(PRE_AUTH.length), reachedAt).then(
          () => write(ANONYMOUS_SENT, [...new Set([...read<string[]>(ANONYMOUS_SENT, []), step])]),
          () => {},
        );
      }
    },
    /** A post-auth step, sent with everything still pending. */
    record(step: string, userId: string) {
      addPending(step, userId);
      return sendPending(userId);
    },
    /** Any new shift. Only the first after onboarding tracked on this browser counts, so accounts set up elsewhere get no late first shift. */
    async recordShiftCreated(method: ShiftCreation, userId: string) {
      const sent = sentSteps(userId);
      if (sent.has(FIRST_SHIFT)) return;
      if (!pending(userId)[FIRST_SHIFT]) {
        const tracked = [...sent, ...Object.keys(pending(userId))].some((step) => !step.startsWith(PRE_AUTH));
        if (!tracked) return;
        addPending(FIRST_SHIFT, userId);
        addPending(`first_shift_via_${method}`, userId);
      }
      await sendPending(userId);
    },
  };
}
