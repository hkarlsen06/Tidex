import type { SupplementRule } from "./types";

/** The rules the user added on top of an agreement (`origin: "local"`). */
export const isLocalRule = (rule: Pick<SupplementRule, "origin">) => rule.origin === "local";

/** The rules without `origin`: an agreement's, or the user's own on custom pay. */
export const agreementRules = (rules: readonly SupplementRule[]): SupplementRule[] => rules.filter((rule) => !isLocalRule(rule));

export const localRules = (rules: readonly SupplementRule[]): SupplementRule[] => rules.filter(isLocalRule);
