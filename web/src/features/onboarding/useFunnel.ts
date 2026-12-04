import { api } from "@convex/_generated/api";
import { type ReactMutation, useMutation } from "convex/react";
import { createFunnel } from "./funnel";

type Mutations = { recordSteps: ReactMutation<typeof api.onboarding.recordSteps>; recordPreauthStep: ReactMutation<typeof api.onboarding.recordPreauthStep> };
let mutations: Mutations;

// One recorder for the app, so its send queue spans screens. Admin Stats tells web rows from iOS ones by `platform`.
const funnel = createFunnel(localStorage, {
  send: (steps, userId) => mutations.recordSteps({ steps, platform: "web", expected_user_id: userId }),
  sendPreAuth: (install_id, step, reached_at) => mutations.recordPreauthStep({ install_id, step, reached_at, platform: "web" }),
});

export function useFunnel() {
  mutations = { recordSteps: useMutation(api.onboarding.recordSteps), recordPreauthStep: useMutation(api.onboarding.recordPreauthStep) };
  return funnel;
}
