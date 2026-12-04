import { describe, expect, test } from "bun:test";
import { createFunnel, type FunnelTransport } from "./funnel";

const memory = () => {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
};

function setup(fail = false) {
  const state = { fail, sent: [] as string[][], preauth: [] as string[] };
  const transport: FunnelTransport = {
    send: async (steps) => {
      if (state.fail) throw new Error("offline");
      state.sent.push(steps.map((s) => s.step));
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
});
