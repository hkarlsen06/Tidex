// Port of Shared/SupplementRule.swift (SupplementCombination, withUserCombinations) and
// OnboardingSupplementRule with its init(from:) in WageSnapshotEditorSheet.swift.
import { ADD_ON_STACKING_GROUP_PREFIX } from "@payroll";
import { newId } from "@/data/ids";
import type { SupplementRule, SupplementRuleDraft } from "./types";

/** How a supplement combines with the others that overlap it, derived from `stackingGroup`. */
export type SupplementCombination =
  | { kind: "highestWins" }
  | { kind: "addsOnTop"; group: string }
  | { kind: "agreement"; group: string };

const HIGHEST_WINS: SupplementCombination = { kind: "highestWins" };

export function combinationOf(stackingGroup?: string | null): SupplementCombination {
  if (!stackingGroup) return HIGHEST_WINS;
  return stackingGroup.startsWith(ADD_ON_STACKING_GROUP_PREFIX)
    ? { kind: "addsOnTop", group: stackingGroup }
    : { kind: "agreement", group: stackingGroup };
}

export function stackingGroupOf(combination: SupplementCombination): string | undefined {
  return combination.kind === "highestWins" ? undefined : combination.group;
}

export const isAddsOnTop = (c: SupplementCombination) => c.kind === "addsOnTop";
export const isAgreement = (c: SupplementCombination) => c.kind === "agreement";

const sameCombination = (a: SupplementCombination, b: SupplementCombination) =>
  a.kind === b.kind && stackingGroupOf(a) === stackingGroupOf(b);

/** The combination after the user flips the switch. An agreement group never changes. */
export function settingAddsOnTop(combination: SupplementCombination, isOn: boolean): SupplementCombination {
  switch (combination.kind) {
    case "agreement":
      return combination;
    case "addsOnTop":
      return isOn ? combination : HIGHEST_WINS;
    case "highestWins":
      return isOn ? { kind: "addsOnTop", group: ADD_ON_STACKING_GROUP_PREFIX + newId() } : combination;
  }
}

/** A custom supplement with the iOS defaults: no days, 18:00-21:00, fixed, 22. */
export function newSupplementDraft(): SupplementRuleDraft {
  return { id: newId(), days: [], fromTime: "18:00", toTime: "21:00", type: "fixed", value: 22 };
}

export function supplementDraftFromRule(rule: SupplementRule): SupplementRuleDraft {
  const days = [...new Set(rule.days.map((day) => (day === 0 ? 7 : day)))].sort((a, b) => a - b);
  return {
    id: newId(),
    days,
    fromTime: rule.from,
    toTime: rule.to,
    type: rule.rate != null ? "fixed" : "percent",
    value: rule.rate ?? rule.percent ?? 0,
    sourceRule: rule,
  };
}

const asHHMM = (time: string) => time as SupplementRule["from"];
/** A time field can't show 24:00, so an end at midnight saves as 24:00 and a rule from 00:00 covers the whole day. */
const endHHMM = (time: string) => asHHMM(time === "00:00" ? "24:00" : time);

/** Keys with an undefined value never reach the server (it rejects null and wants omitted keys). */
function omitUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined && v !== null)) as T;
}

export function supplementDraftToRule(draft: SupplementRuleDraft): SupplementRule {
  const source = draft.sourceRule;
  return omitUndefined<SupplementRule>({
    days: [...new Set(draft.days)].sort((a, b) => a - b),
    from: asHHMM(draft.fromTime),
    to: endHHMM(draft.toTime),
    rate: draft.type === "fixed" ? draft.value : undefined,
    percent: draft.type === "percent" ? draft.value : undefined,
    stackingGroup: source?.stackingGroup,
    dates: source?.dates,
    excludedDates: source?.excludedDates,
    shiftStartDates: source?.shiftStartDates,
    excludedShiftStartDates: source?.excludedShiftStartDates,
    shiftStartBefore: source?.shiftStartBefore,
    minimumRate: source?.minimumRate,
    percentageBaseRate: source?.percentageBaseRate,
    origin: source?.origin,
  });
}

export const isLocalDraft = (draft: SupplementRuleDraft) => draft.sourceRule?.origin === "local";

/** The draft tagged as a rule the user added on top of an agreement. */
export function markDraftLocal(draft: SupplementRuleDraft): SupplementRuleDraft {
  if (isLocalDraft(draft)) return draft;
  return { ...draft, sourceRule: { ...(draft.sourceRule ?? supplementDraftToRule(draft)), origin: "local" } };
}

export const draftCombination = (draft: SupplementRuleDraft) => combinationOf(draft.sourceRule?.stackingGroup);

/** The draft with another combination. It lives in `sourceRule`, which `supplementDraftToRule` saves. */
export function setDraftCombination(draft: SupplementRuleDraft, combination: SupplementCombination): SupplementRuleDraft {
  if (sameCombination(combination, draftCombination(draft))) return draft;
  const source: SupplementRule = draft.sourceRule
    ? { ...draft.sourceRule }
    : omitUndefined<SupplementRule>({
        days: [...draft.days].sort((a, b) => a - b),
        from: asHHMM(draft.fromTime),
        to: endHHMM(draft.toTime),
        rate: draft.type === "fixed" ? draft.value : undefined,
        percent: draft.type === "percent" ? draft.value : undefined,
      });
  const group = stackingGroupOf(combination);
  if (group === undefined) delete source.stackingGroup;
  else source.stackingGroup = group;
  return { ...draft, sourceRule: source };
}

/**
 * The rules as a job with custom pay shows them, where the user's switch is the only
 * combination. The rules without a group, or else the largest agreement group, compete as
 * before, and every other agreement group adds on top.
 */
export function withUserCombinations(rules: SupplementRule[]): SupplementRule[] {
  const sizes = new Map<string, number>();
  let hasHighestWins = false;
  for (const rule of rules) {
    const combination = combinationOf(rule.stackingGroup);
    if (combination.kind === "agreement") sizes.set(combination.group, (sizes.get(combination.group) ?? 0) + 1);
    else if (combination.kind === "highestWins") hasHighestWins = true;
  }
  // Largest group wins; equal sizes go to the smaller key (Swift's min with a reversed size comparison).
  let competing: string | undefined;
  if (!hasHighestWins) {
    let best: [string, number] | undefined;
    for (const entry of sizes) {
      if (!best || entry[1] > best[1] || (entry[1] === best[1] && entry[0] < best[0])) best = entry;
    }
    competing = best?.[0];
  }
  return rules.map((rule) => {
    const combination = combinationOf(rule.stackingGroup);
    if (combination.kind !== "agreement") return rule;
    const next = { ...rule };
    if (combination.group === competing) delete next.stackingGroup;
    else next.stackingGroup = `${ADD_ON_STACKING_GROUP_PREFIX}agreement-${combination.group}`;
    return next;
  });
}
