import { describe, expect, test } from "bun:test";
import { createFunnel, type FunnelTransport } from "./funnel";

const memory = () => {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
};

function setup(fail = false) {
  const state = { fail, sent: [] as string[][], sentAs: [] as string[], preauth: [] as string[], hold: null as Promise<void> | null };
  const transport: FunnelTransport = {
    send: async (steps, userId) => {
      if (state.hold) await state.hold;
      if (state.fail) throw new Error("offline");
      state.sent.push(steps.map((s) => s.step));
      state.sentAs.push(userId);
    },
    sendPreAuth: async (_id, step) => {
      if (state.fail) throw new Error("offline");
      state.preauth.push(step);
    },
  };
  return { state, funnel: createFunnel(memory(), transport) };
}

describe("onboarding funnel", () => {
  test("pre-auth pages go out with the user's first step, and each step is sent once", async () => {
    const { state, funnel } = setup();
    funnel.recordPreAuth("welcome");
    await funnel.record("postauth_purpose", "u1");
    await funnel.record("postauth_purpose", "u1");
    await funnel.record("purpose_pay", "u1");
    expect(state.sent).toEqual([["preauth_welcome", "postauth_purpose"], ["purpose_pay"]]);
  });

  test("a failed send stays pending and goes out with the next step", async () => {
    const { state, funnel } = setup(true);
    await funnel.record("postauth_purpose", "u1");
    expect(state.sent).toEqual([]);
    state.fail = false;
    await funnel.record("postauth_jobBasics", "u1");
    expect(state.sent).toEqual([["postauth_purpose", "postauth_jobBasics"]]);
  });

  test("an anonymous page that failed to send is retried with the next page", async () => {
    const { state, funnel } = setup(true);
    funnel.recordPreAuth("welcome");
    await Promise.resolve();
    state.fail = false;
    funnel.recordPreAuth("add_shift_simulator");
    await new Promise((r) => setTimeout(r, 0));
    expect(state.preauth.sort()).toEqual(["add_shift_simulator", "welcome"]);
  });

  test("the first shift after tracked onboarding is sent once, with how it was made", async () => {
    const { state, funnel } = setup();
    await funnel.record("onboarding_completed", "u1");
    await funnel.recordShiftCreated("recurring", "u1");
    await funnel.recordShiftCreated("manual", "u1");
    expect(state.sent).toEqual([["onboarding_completed"], ["first_shift_added", "first_shift_via_recurring"]]);
  });

  test("an account whose onboarding this browser never saw gets no first shift", async () => {
    const { state, funnel } = setup();
    funnel.recordPreAuth("welcome");
    await funnel.recordShiftCreated("clock", "u1");
    expect(state.sent).toEqual([]);
  });

  test("a first shift that failed to send keeps its method when a later shift retries it", async () => {
    const { state, funnel } = setup();
    await funnel.record("onboarding_completed", "u1");
    state.fail = true;
    await funnel.recordShiftCreated("calendar_import", "u1");
    state.fail = false;
    await funnel.recordShiftCreated("manual", "u1");
    expect(state.sent).toEqual([["onboarding_completed"], ["first_shift_added", "first_shift_via_calendar_import"]]);
  });

  test("a step another account left unsent never goes out as the next account's", async () => {
    const { state, funnel } = setup(true);
    funnel.recordPreAuth("welcome");
    await funnel.record("purpose_pay", "a");
    state.fail = false;
    await funnel.record("purpose_friends", "b");
    expect(state.sent).toEqual([["preauth_welcome", "purpose_friends"]]);
    await funnel.record("postauth_result", "a");
    expect(state.sent.at(-1)).toEqual(["purpose_pay", "postauth_result"]);
    expect(state.sentAs).toEqual(["b", "a"]);
  });

  test("a step that waited behind another account's send goes out as its own account", async () => {
    const { state, funnel } = setup();
    let release = () => {};
    state.hold = new Promise((done) => (release = done));
    const first = funnel.record("purpose_pay", "a");
    await funnel.record("purpose_friends", "b");
    state.hold = null;
    release();
    await first;
    expect(state.sent).toEqual([["purpose_pay"], ["purpose_friends"]]);
    expect(state.sentAs).toEqual(["a", "b"]);
  });
});
