// Writes ios/TidexAppTests/Fixtures/SupplementStackingVectors.json: supplement rules and the local
// rules that supplementStackingConflicts (convex/lib/shared/payroll) says add to an agreement rule.
// SupplementStackingVectorTests.swift runs the app's port on the same rules and expects the same
// indexes, and supplement-stacking.test.ts keeps the file current. Rewrite it with
// `bun backend/scripts/supplement-stacking-vectors.ts`.

import { type SupplementRule, type SupplementStackingConflict, supplementStackingConflicts } from "../convex/lib/shared/payroll";

export const SUPPLEMENT_STACKING_VECTORS_PATH = new URL(
  "../../ios/TidexAppTests/Fixtures/SupplementStackingVectors.json",
  import.meta.url,
);

export type StackingCase = {
  name: string;
  rules: SupplementRule[];
  /** What the case must report, written by hand so the engine does not grade itself. */
  expected: SupplementStackingConflict[];
};

const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];

const agreement = (days: number[], from: string, to: string, extra: Partial<SupplementRule> = {}): SupplementRule => ({
  days,
  from,
  to,
  rate: 40,
  ...extra,
});

const local = (days: number[], from: string, to: string, extra: Partial<SupplementRule> = {}): SupplementRule => ({
  days,
  from,
  to,
  rate: 110,
  origin: "local",
  ...extra,
});

const ADD_ON = "add-on:11111111-1111-4111-8111-111111111111";

export const STACKING_CASES: StackingCase[] = [
  {
    name: "a local add-on and a new agreement night supplement for the same hours",
    rules: [agreement(ALL_DAYS, "00:00", "06:00"), local(ALL_DAYS, "00:00", "06:00", { stackingGroup: ADD_ON })],
    expected: [{ localIndex: 1, agreementIndexes: [0] }],
  },
  {
    name: "a local rule in the same named group as the agreement rule",
    rules: [
      agreement(ALL_DAYS, "00:00", "06:00", { stackingGroup: "night" }),
      local(ALL_DAYS, "00:00", "06:00", { stackingGroup: "night" }),
    ],
    expected: [],
  },
  {
    name: "two rules without a group compete",
    rules: [agreement(ALL_DAYS, "00:00", "06:00"), local(ALL_DAYS, "00:00", "06:00")],
    expected: [],
  },
  {
    name: "an empty group is the same as no group",
    rules: [agreement(ALL_DAYS, "00:00", "06:00", { stackingGroup: "" }), local(ALL_DAYS, "00:00", "06:00")],
    expected: [],
  },
  {
    name: "an agreement group against a local rule without one",
    rules: [agreement(ALL_DAYS, "22:00", "06:00", { stackingGroup: "night" }), local(ALL_DAYS, "00:00", "03:00")],
    expected: [{ localIndex: 1, agreementIndexes: [0] }],
  },
  {
    name: "windows that only touch",
    rules: [agreement(ALL_DAYS, "06:00", "12:00"), local(ALL_DAYS, "00:00", "06:00", { stackingGroup: ADD_ON })],
    expected: [],
  },
  {
    name: "a local rule that starts a minute before the agreement rule ends",
    rules: [agreement(ALL_DAYS, "00:00", "06:00"), local(ALL_DAYS, "05:59", "08:00", { stackingGroup: ADD_ON })],
    expected: [{ localIndex: 1, agreementIndexes: [0] }],
  },
  {
    name: "a Friday night window carries into Saturday morning",
    rules: [agreement([6], "00:00", "06:00"), local([5], "22:00", "06:00", { stackingGroup: ADD_ON })],
    expected: [{ localIndex: 1, agreementIndexes: [0] }],
  },
  {
    name: "a Friday night window does not reach back to Friday morning",
    rules: [agreement([5], "00:00", "06:00"), local([5], "22:00", "06:00", { stackingGroup: ADD_ON })],
    expected: [],
  },
  {
    name: "the agreement window is the one that crosses midnight",
    rules: [agreement([3], "20:00", "04:00"), local([4], "02:00", "05:00", { stackingGroup: ADD_ON })],
    expected: [{ localIndex: 1, agreementIndexes: [0] }],
  },
  {
    name: "Sunday night into Monday wraps the week",
    rules: [agreement([1], "00:00", "03:00"), local([7], "23:00", "02:00", { stackingGroup: ADD_ON })],
    expected: [{ localIndex: 1, agreementIndexes: [0] }],
  },
  {
    name: "Monday night does not reach back to the Sunday before",
    rules: [agreement([7], "00:00", "03:00"), local([1], "23:00", "02:00", { stackingGroup: ADD_ON })],
    expected: [],
  },
  {
    name: "different weekdays at the same hours",
    rules: [agreement([6, 7], "00:00", "06:00"), local([1, 2, 3, 4, 5], "00:00", "06:00", { stackingGroup: ADD_ON })],
    expected: [],
  },
  {
    name: "a local rule that starts and ends at midnight covers the whole day",
    rules: [agreement([6], "18:00", "24:00"), local([6], "00:00", "00:00", { stackingGroup: ADD_ON })],
    expected: [{ localIndex: 1, agreementIndexes: [0] }],
  },
  {
    name: "a whole-day rule from 06:00 reaches the next morning",
    rules: [agreement([2], "00:00", "05:00"), local([1], "06:00", "06:00", { stackingGroup: ADD_ON })],
    expected: [{ localIndex: 1, agreementIndexes: [0] }],
  },
  {
    name: "a window that ends at 24:00",
    rules: [agreement([2], "18:00", "24:00"), local([2], "23:00", "01:00", { stackingGroup: ADD_ON })],
    expected: [{ localIndex: 1, agreementIndexes: [0] }],
  },
  {
    name: "an agreement rule whose from and to are equal covers the whole day",
    rules: [agreement(ALL_DAYS, "06:00", "06:00"), local(ALL_DAYS, "00:00", "12:00", { stackingGroup: ADD_ON })],
    expected: [{ localIndex: 1, agreementIndexes: [0] }],
  },
  {
    name: "unreadable times never apply",
    rules: [agreement(ALL_DAYS, "6am", "12:00"), local(ALL_DAYS, "07:00", "25:00", { stackingGroup: ADD_ON })],
    expected: [],
  },
  {
    name: "a percent rule against a fixed rate rule",
    rules: [
      agreement(ALL_DAYS, "18:00", "22:00", { rate: undefined, percent: 25 }),
      local(ALL_DAYS, "20:00", "23:00", { stackingGroup: ADD_ON }),
    ],
    expected: [{ localIndex: 1, agreementIndexes: [0] }],
  },
  {
    name: "a local percent rule against a fixed agreement rate",
    rules: [agreement(ALL_DAYS, "18:00", "22:00"), local(ALL_DAYS, "20:00", "23:00", { rate: undefined, percent: 30, stackingGroup: ADD_ON })],
    expected: [{ localIndex: 1, agreementIndexes: [0] }],
  },
  {
    name: "rules that pay nothing",
    rules: [
      agreement(ALL_DAYS, "00:00", "06:00", { rate: 0 }),
      local(ALL_DAYS, "00:00", "06:00", { rate: 0, stackingGroup: ADD_ON }),
      local(ALL_DAYS, "01:00", "02:00", { stackingGroup: ADD_ON }),
      agreement(ALL_DAYS, "03:00", "04:00", { rate: undefined, percent: 0 }),
      local(ALL_DAYS, "03:00", "04:00", { stackingGroup: ADD_ON }),
    ],
    expected: [],
  },
  {
    name: "a percent rule with a minimum rate still pays",
    rules: [
      agreement(ALL_DAYS, "03:00", "04:00", { rate: undefined, percent: 0, minimumRate: 12 }),
      local(ALL_DAYS, "03:00", "04:00", { stackingGroup: ADD_ON }),
    ],
    expected: [{ localIndex: 1, agreementIndexes: [0] }],
  },
  {
    name: "a local rule against two agreement rules in different groups",
    rules: [
      agreement(ALL_DAYS, "00:00", "06:00"),
      agreement(ALL_DAYS, "02:00", "08:00", { stackingGroup: "night" }),
      agreement(ALL_DAYS, "04:00", "05:00", { stackingGroup: ADD_ON }),
      agreement([2], "00:00", "06:00", { stackingGroup: "tuesday" }),
      local(ALL_DAYS, "03:00", "04:00", { stackingGroup: ADD_ON }),
    ],
    expected: [{ localIndex: 4, agreementIndexes: [0, 1, 3] }],
  },
  {
    name: "two local rules report separately, in rule order",
    rules: [
      local(ALL_DAYS, "20:00", "22:00", { stackingGroup: ADD_ON }),
      agreement(ALL_DAYS, "21:00", "23:00"),
      local(ALL_DAYS, "10:00", "11:00", { stackingGroup: ADD_ON }),
      local(ALL_DAYS, "22:30", "23:30", { stackingGroup: "add-on:22222222-2222-4222-8222-222222222222" }),
    ],
    expected: [
      { localIndex: 0, agreementIndexes: [1] },
      { localIndex: 3, agreementIndexes: [1] },
    ],
  },
  {
    name: "local rules never conflict with each other",
    rules: [local(ALL_DAYS, "00:00", "06:00", { stackingGroup: ADD_ON }), local(ALL_DAYS, "00:00", "06:00")],
    expected: [],
  },
  {
    name: "agreement rules never conflict with each other",
    rules: [agreement(ALL_DAYS, "00:00", "06:00"), agreement(ALL_DAYS, "00:00", "06:00", { stackingGroup: "night" })],
    expected: [],
  },
  {
    name: "a local rule with no days",
    rules: [agreement(ALL_DAYS, "00:00", "06:00"), local([], "00:00", "06:00", { stackingGroup: ADD_ON })],
    expected: [],
  },
  {
    name: "dates narrow a rule to their weekdays",
    rules: [
      agreement([5], "08:00", "12:00"),
      agreement([4], "08:00", "12:00", { stackingGroup: "thursday" }),
      // 2026-12-24 is a Thursday.
      local(ALL_DAYS, "09:00", "10:00", { dates: ["2026-12-24"], stackingGroup: ADD_ON }),
    ],
    expected: [{ localIndex: 2, agreementIndexes: [1] }],
  },
  {
    name: "dates that are all excluded leave no weekday",
    rules: [
      agreement(ALL_DAYS, "08:00", "12:00"),
      local(ALL_DAYS, "09:00", "10:00", { dates: ["2026-12-24"], excludedDates: ["2026-12-24"], stackingGroup: ADD_ON }),
    ],
    expected: [],
  },
  {
    name: "an empty dates list never applies",
    rules: [agreement(ALL_DAYS, "08:00", "12:00"), local(ALL_DAYS, "09:00", "10:00", { dates: [], stackingGroup: ADD_ON })],
    expected: [],
  },
  {
    name: "excluded dates on a rule without dates are ignored",
    rules: [
      agreement(ALL_DAYS, "08:00", "12:00", { excludedDates: ["2026-12-24"] }),
      local(ALL_DAYS, "09:00", "10:00", { excludedDates: ["2026-12-24"], stackingGroup: ADD_ON }),
    ],
    expected: [{ localIndex: 1, agreementIndexes: [0] }],
  },
  {
    name: "dates that are not calendar dates leave no weekday",
    rules: [
      agreement(ALL_DAYS, "08:00", "12:00"),
      local(ALL_DAYS, "09:00", "10:00", { dates: ["2026-02-30", "2026-13-01", "24 December"], stackingGroup: ADD_ON }),
    ],
    expected: [],
  },
  {
    name: "a leap day is a Tuesday in 2028",
    rules: [
      agreement([2], "08:00", "12:00"),
      agreement([3], "08:00", "12:00", { stackingGroup: "wednesday" }),
      local(ALL_DAYS, "09:00", "10:00", { dates: ["2028-02-29"], stackingGroup: ADD_ON }),
    ],
    expected: [{ localIndex: 2, agreementIndexes: [0] }],
  },
  {
    name: "a 1900 date is not a leap day",
    rules: [agreement(ALL_DAYS, "08:00", "12:00"), local(ALL_DAYS, "09:00", "10:00", { dates: ["1900-02-29"], stackingGroup: ADD_ON })],
    expected: [],
  },
  {
    name: "a window from the day before reaches a date",
    rules: [
      // 2026-12-25 is a Friday. The Thursday night window reaches into it.
      agreement([4], "22:00", "06:00"),
      local(ALL_DAYS, "01:00", "02:00", { dates: ["2026-12-25"], stackingGroup: ADD_ON }),
    ],
    expected: [{ localIndex: 1, agreementIndexes: [0] }],
  },
  {
    name: "shift start dates reach a day either side",
    rules: [
      // 2026-12-24 is a Thursday.
      agreement([3], "08:00", "12:00"),
      agreement([5], "08:00", "12:00", { stackingGroup: "friday" }),
      agreement([6], "08:00", "12:00", { stackingGroup: "saturday" }),
      local(ALL_DAYS, "09:00", "10:00", { shiftStartDates: ["2026-12-24"], stackingGroup: ADD_ON }),
    ],
    expected: [{ localIndex: 3, agreementIndexes: [0, 1] }],
  },
  {
    name: "an empty shift start dates list never applies",
    rules: [agreement(ALL_DAYS, "08:00", "12:00"), local(ALL_DAYS, "09:00", "10:00", { shiftStartDates: [], stackingGroup: ADD_ON })],
    expected: [],
  },
  {
    name: "excluded shift start dates are ignored",
    rules: [
      agreement(ALL_DAYS, "08:00", "12:00"),
      local(ALL_DAYS, "09:00", "10:00", { excludedShiftStartDates: ["2026-12-24"], stackingGroup: ADD_ON }),
    ],
    expected: [{ localIndex: 1, agreementIndexes: [0] }],
  },
  {
    name: "shift start before is ignored unless no shift can start before it",
    rules: [
      agreement(ALL_DAYS, "08:00", "12:00", { shiftStartBefore: "07:00" }),
      local(ALL_DAYS, "09:00", "10:00", { shiftStartBefore: "00:00", stackingGroup: ADD_ON }),
      local(ALL_DAYS, "09:00", "10:00", { shiftStartBefore: "garbage", stackingGroup: ADD_ON }),
      local(ALL_DAYS, "11:00", "12:00", { shiftStartBefore: "06:00", stackingGroup: ADD_ON }),
    ],
    expected: [{ localIndex: 3, agreementIndexes: [0] }],
  },
];

export type SupplementStackingVectors = {
  cases: { name: string; rules: SupplementRule[]; conflicts: SupplementStackingConflict[] }[];
};

export function buildSupplementStackingVectors(): SupplementStackingVectors {
  return {
    cases: STACKING_CASES.map(({ name, rules }) => ({ name, rules, conflicts: supplementStackingConflicts(rules) })),
  };
}

if (import.meta.main) {
  await Bun.write(SUPPLEMENT_STACKING_VECTORS_PATH, `${JSON.stringify(buildSupplementStackingVectors(), null, 2)}\n`);
  console.log(`Wrote ${SUPPLEMENT_STACKING_VECTORS_PATH.pathname}`);
}
