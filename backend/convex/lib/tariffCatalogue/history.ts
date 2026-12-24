import type { OvertimeConfig, SupplementRule } from "../shared/payroll/types";

/**
 * Saved pay entries copy their agreement's rules, so a copy can predate a correction. The
 * agreement upkeep recognises the copies below and brings them up to date. When you correct a
 * definition the catalogue has shipped, add the definition it replaces here, under the same
 * agreement version. A copy that differs from every known definition is left as it is.
 */
export type SupersededDefinition = {
  tariff_type_id: string;
  /** When the catalogue stopped shipping this definition. */
  replaced_on: string;
  overtime?: OvertimeConfig;
  supplements?: { rules: SupplementRule[] };
  /**
   * Set when an earlier period had the same overtime. A copy then counts as this one only on an
   * entry whose supplements copy the current version.
   */
  only_with_current_supplements?: true;
  /**
   * Set when the correction changed the overtime for set dates in a way overtime the user set must
   * have too. The upkeep then swaps only those dated rules and keeps the user's own.
   */
  dates_reach_own_overtime?: true;
};

const retailOvertime = [
  { days: [1, 2, 3, 4, 5, 6], from: "00:00", to: "08:00", percent: 100, appliesOnHolidays: false },
  { days: [1, 2, 3, 4, 5, 6], from: "08:00", to: "21:00", percent: 50, appliesOnHolidays: false },
  { days: [1, 2, 3, 4, 5, 6], from: "21:00", to: "24:00", percent: 100, appliesOnHolidays: false },
  { days: [7], from: "00:00", to: "24:00", percent: 100, appliesOnHolidays: false },
  { days: [1, 2, 3, 4, 5, 6, 7], from: "00:00", to: "24:00", percent: 100, appliesOnHolidays: true },
] as OvertimeConfig["rules"];
const allDays = [1, 2, 3, 4, 5, 6, 7];
const handelEves = ["2026-12-24", "2026-12-31", "2026-05-23", "2027-12-24", "2027-12-31", "2027-05-15", "2028-12-24", "2028-12-31", "2028-06-03"];
const handelEasterSaturdays = ["2026-04-04", "2027-03-27", "2028-04-15"];
const handelEveRules: SupplementRule[] = [
  { days: allDays, dates: handelEves, from: "13:15", to: "24:00", percent: 100 },
  { days: allDays, dates: handelEasterSaturdays, from: "00:00", to: "24:00", percent: 100 },
];

/** Every public holiday and Easter Eve, as the kiosk rules list them. */
const kioskWholeDays = [
  "2026-01-01", "2026-04-02", "2026-04-03", "2026-04-05", "2026-04-06", "2026-05-01", "2026-05-14",
  "2026-05-17", "2026-05-24", "2026-05-25", "2026-12-25", "2026-12-26", "2026-04-04", "2027-01-01",
  "2027-03-25", "2027-03-26", "2027-03-28", "2027-03-29", "2027-05-01", "2027-05-06", "2027-05-16",
  "2027-05-17", "2027-05-17", "2027-12-25", "2027-12-26", "2027-03-27", "2028-01-01", "2028-04-13",
  "2028-04-14", "2028-04-16", "2028-04-17", "2028-05-01", "2028-05-17", "2028-05-25", "2028-06-04",
  "2028-06-05", "2028-12-25", "2028-12-26", "2028-04-15",
];
const kioskRetained: SupplementRule[] = [
  { days: allDays, from: "00:00", to: "06:00", rate: 110 },
  { days: [7], from: "00:00", to: "24:00", rate: 115 },
  { days: allDays, dates: kioskWholeDays, from: "00:00", to: "24:00", rate: 115 },
  { days: allDays, dates: handelEves, from: "13:15", to: "24:00", rate: 115 },
];

/** The public holidays of 2026 to 2028. */
const publicHolidays = [
  "2026-01-01", "2026-04-02", "2026-04-03", "2026-04-05", "2026-04-06", "2026-05-01", "2026-05-14",
  "2026-05-17", "2026-05-24", "2026-05-25", "2026-12-25", "2026-12-26", "2027-01-01", "2027-03-25",
  "2027-03-26", "2027-03-28", "2027-03-29", "2027-05-01", "2027-05-06", "2027-05-16", "2027-05-17",
  "2027-05-17", "2027-12-25", "2027-12-26", "2028-01-01", "2028-04-13", "2028-04-14", "2028-04-16",
  "2028-04-17", "2028-05-01", "2028-05-17", "2028-05-25", "2028-06-04", "2028-06-05", "2028-12-25",
  "2028-12-26",
];
/** The day before each of them, 30 April and 16 May included. */
const daysBeforePublicHolidays = [
  "2025-12-31", "2026-04-01", "2026-04-02", "2026-04-04", "2026-04-05", "2026-04-30", "2026-05-13",
  "2026-05-16", "2026-05-23", "2026-05-24", "2026-12-24", "2026-12-25", "2026-12-31", "2027-03-24",
  "2027-03-25", "2027-03-27", "2027-03-28", "2027-04-30", "2027-05-05", "2027-05-15", "2027-05-16",
  "2027-05-16", "2027-12-24", "2027-12-25", "2027-12-31", "2028-04-12", "2028-04-13", "2028-04-15",
  "2028-04-16", "2028-04-30", "2028-05-16", "2028-05-24", "2028-06-03", "2028-06-04", "2028-12-24",
  "2028-12-25",
];
/** Easter Eve, Whit Eve, Christmas Eve and New Year's Eve, as the cleaning rules list them. */
const cleaningEves = [
  "2026-04-04", "2026-05-23", "2026-12-24", "2026-12-31", "2027-03-27", "2027-05-15", "2027-12-24",
  "2027-12-31", "2028-04-15", "2028-06-03", "2028-12-24", "2028-12-31",
];
/** Cleaning overtime while every day before a public holiday paid 100%. */
const cleaningRulesBefore = [
  { days: [1, 2, 3, 4, 5, 6], from: "00:00", to: "21:00", percent: 50, appliesOnHolidays: false },
  { days: [1, 2, 3, 4, 5, 6], from: "21:00", to: "24:00", percent: 100, appliesOnHolidays: false },
  { days: [7], from: "00:00", to: "24:00", percent: 100, appliesOnHolidays: false },
  { days: allDays, from: "00:00", to: "24:00", percent: 100, appliesOnHolidays: true },
  { days: [6], from: "00:00", to: "24:00", percent: 100, appliesOnHolidays: false },
  { days: allDays, from: "00:00", to: "24:00", percent: 100, appliesOnHolidays: true, dates: daysBeforePublicHolidays },
] as OvertimeConfig["rules"];
/** What a cleaning apprentice's overtime hour keeps: the adult rates' supplements. */
const cleaningApprentice = {
  baseRate: 247.29,
  retainedSupplements: [
    { days: allDays, from: "21:00", to: "06:00", rate: 29, stackingGroup: "night" },
    { days: [6], from: "18:00", to: "24:00", percent: 50, excludedDates: publicHolidays, stackingGroup: "calendar" },
    { days: [7], from: "00:00", to: "24:00", percent: 75, excludedDates: publicHolidays, stackingGroup: "calendar" },
    { days: allDays, dates: publicHolidays, from: "00:00", to: "24:00", percent: 100, stackingGroup: "calendar" },
    { days: allDays, dates: cleaningEves, from: "13:00", to: "24:00", percent: 100, stackingGroup: "calendar" },
  ] as SupplementRule[],
};
const cleaningNhoDaily = { dailyThresholdHours: 9, dailyThresholdFrom: "2026-06-01" };
/** 30 April and 16 May pay 50% in Handel and cleaning: the agreements name 1 and 17 May apart from the helligdager. */
const MAY_EVES_ON = "2026-12-24";

const HK_RETAIL_HOLIDAYS_ON = "2026-12-22";
/** HK–Virke: overtime from 13:00 on Saturdays and the days before a helligdag is 100% (section 3.3). */
const HK_AFTERNOONS_ON = "2026-12-24";
const hkDailyLimit = { dailyThresholdHours: 9, dailyThresholdFrom: "2016-04-01" };
const hkRulesBeforeHolidays: SupplementRule[] = [
  { days: [1, 2, 3, 4, 5], from: "18:00", to: "21:00", rate: 22 },
  { days: [1, 2, 3, 4, 5], from: "21:00", to: "24:00", rate: 45 },
  { days: [6], from: "13:00", to: "15:00", rate: 45 },
  { days: [6], from: "15:00", to: "18:00", rate: 55 },
  { days: [6], from: "18:00", to: "24:00", rate: 110 },
  { days: [7], from: "00:00", to: "24:00", rate: 115 },
];

export const supersededDefinitions: SupersededDefinition[] = [
  {
    // a0163e399: holiday-eve supplements now pay on top of ordinary UB instead of replacing it.
    tariff_type_id: "handel_nho",
    replaced_on: "2026-12-01",
    overtime: {
      enabled: true,
      weeklyThresholdHours: 37.5,
      retainSupplements: false,
      rules: [
        ...retailOvertime,
        { days: [6], from: "13:00", to: "24:00", percent: 100, appliesOnHolidays: false },
        {
          days: allDays,
          from: "13:00",
          to: "24:00",
          percent: 100,
          appliesOnHolidays: true,
          dates: [
            "2025-12-31", "2026-04-01", "2026-04-02", "2026-04-04", "2026-04-05", "2026-04-30", "2026-05-13",
            "2026-05-16", "2026-05-23", "2026-05-24", "2026-12-24", "2026-12-25", "2026-12-31", "2027-03-24",
            "2027-03-25", "2027-03-27", "2027-03-28", "2027-04-30", "2027-05-05", "2027-05-15", "2027-05-16",
            "2027-05-16", "2027-12-24", "2027-12-25", "2027-12-31", "2028-04-12", "2028-04-13", "2028-04-15",
            "2028-04-16", "2028-04-30", "2028-05-16", "2028-05-24", "2028-06-03", "2028-06-04", "2028-12-24",
            "2028-12-25",
          ],
        },
      ],
      retainedSupplements: handelEveRules,
    },
    supplements: {
      rules: [
        { days: [1, 2, 3, 4, 5], from: "18:00", to: "21:00", rate: 22 },
        { days: [1, 2, 3, 4, 5], from: "21:00", to: "24:00", rate: 45 },
        { days: [6], from: "13:00", to: "15:00", rate: 55 },
        { days: [6], from: "15:00", to: "18:00", rate: 65 },
        { days: [6], from: "18:00", to: "24:00", rate: 120 },
        { days: [7], from: "00:00", to: "24:00", rate: 120 },
        ...handelEveRules,
      ],
    },
  },
  {
    // 161e96db5: work after 13:00 on the eves of holidays pays 100% overtime.
    tariff_type_id: "butikk_nho",
    replaced_on: "2026-12-01",
    overtime: {
      enabled: true,
      weeklyThresholdHours: 37.5,
      retainSupplements: false,
      rules: [...retailOvertime, { days: [6], from: "12:00", to: "24:00", percent: 100, appliesOnHolidays: false }],
    },
    supplements: {
      rules: [
        { days: [1, 2, 3, 4, 5], from: "18:00", to: "21:00", rate: 21 },
        { days: [1, 2, 3, 4, 5], from: "21:00", to: "24:00", rate: 42 },
        { days: [6], from: "13:00", to: "16:00", rate: 42 },
        { days: [6], from: "16:00", to: "24:00", rate: 84 },
      ],
    },
  },
  {
    // Work after 13:15 on the eves is 100% overtime, and red days pay the Sunday rate.
    tariff_type_id: "hk_retail",
    replaced_on: HK_RETAIL_HOLIDAYS_ON,
    overtime: { enabled: true, weeklyThresholdHours: 37.5, retainSupplements: false, rules: retailOvertime, ...hkDailyLimit },
    supplements: { rules: hkRulesBeforeHolidays },
    dates_reach_own_overtime: true,
  },
  {
    // The database's June 2026 row, whose rates and supplements are the current version's. Its
    // overtime, with Sunday also marked as a holiday, is the 2024 row's too.
    tariff_type_id: "hk_retail",
    replaced_on: HK_RETAIL_HOLIDAYS_ON,
    overtime: {
      enabled: true,
      weeklyThresholdHours: 37.5,
      rules: retailOvertime.map((rule) => (rule.days.length === 1 ? { ...rule, appliesOnHolidays: true } : rule)),
      ...hkDailyLimit,
    },
    only_with_current_supplements: true,
  },
  {
    // Before the 100% from 13:00 on Saturdays and the days before a helligdag.
    tariff_type_id: "hk_retail",
    replaced_on: HK_AFTERNOONS_ON,
    overtime: {
      enabled: true,
      weeklyThresholdHours: 37.5,
      retainSupplements: false,
      rules: [...retailOvertime, { days: allDays, from: "13:15", to: "24:00", percent: 100, appliesOnHolidays: false, dates: handelEves }],
      ...hkDailyLimit,
    },
  },
  ...[
    ["hk_kiosk", 37.5] as const,
    ["hk_kiosk_355", 35.5] as const,
  ].map(
    ([tariff_type_id, weeklyThresholdHours]): SupersededDefinition => ({
      tariff_type_id,
      replaced_on: HK_AFTERNOONS_ON,
      overtime: { enabled: true, weeklyThresholdHours, retainSupplements: false, rules: retailOvertime, ...hkDailyLimit, retainedSupplements: kioskRetained },
    }),
  ),
  ...[
    ["riksavtalen_hotel", 37.5] as const,
    ["riksavtalen_guard_375", 37.5] as const,
    ["riksavtalen_manual_375", 37.5] as const,
    ["riksavtalen_other_355", 35.5] as const,
    ["riksavtalen_guard_355", 35.5] as const,
    ["riksavtalen_manual_355", 35.5] as const,
  ].map(
    ([tariff_type_id, weeklyThresholdHours]): SupersededDefinition => ({
      // Before overtime followed the clock on Sundays and holidays too (section 4.1 point 1.2).
      tariff_type_id,
      replaced_on: "2026-12-24",
      overtime: {
        enabled: true,
        weeklyThresholdHours,
        retainSupplements: true,
        rules: [
          { days: [1, 2, 3, 4, 5, 6], from: "00:00", to: "06:00", percent: 100, appliesOnHolidays: false },
          { days: [1, 2, 3, 4, 5, 6], from: "06:00", to: "21:00", percent: 50, appliesOnHolidays: false },
          { days: [1, 2, 3, 4, 5, 6], from: "21:00", to: "24:00", percent: 100, appliesOnHolidays: false },
          { days: [7], from: "00:00", to: "24:00", percent: 100, appliesOnHolidays: false },
          { days: allDays, from: "00:00", to: "24:00", percent: 100, appliesOnHolidays: true },
        ],
      },
    }),
  ),
  {
    tariff_type_id: "handel_nho",
    replaced_on: MAY_EVES_ON,
    overtime: {
      enabled: true,
      weeklyThresholdHours: 37.5,
      retainSupplements: false,
      rules: [
        ...retailOvertime,
        { days: [6], from: "13:00", to: "24:00", percent: 100, appliesOnHolidays: false },
        { days: allDays, from: "13:00", to: "24:00", percent: 100, appliesOnHolidays: true, dates: daysBeforePublicHolidays },
      ],
      dailyThresholdHours: 9,
      dailyThresholdFrom: "2026-04-01",
      retainedSupplements: handelEveRules.map((rule) => ({ ...rule, stackingGroup: "holiday" })),
    },
  },
  ...[
    ["cleaning_nho_375", 37.5, cleaningNhoDaily] as const,
    ["cleaning_nho_355", 35.5, cleaningNhoDaily] as const,
    ["cleaning_nho_336", 33.6, cleaningNhoDaily] as const,
    ["cleaning_nho_apprentice", 37.5, { ...cleaningNhoDaily, ...cleaningApprentice }] as const,
    ["cleaning_virke_375", 37.5, {}] as const,
    ["cleaning_virke_355", 35.5, {}] as const,
    ["cleaning_virke_336", 33.6, {}] as const,
    ["cleaning_virke_apprentice", 37.5, cleaningApprentice] as const,
  ].map(
    ([tariff_type_id, weeklyThresholdHours, rest]): SupersededDefinition => ({
      tariff_type_id,
      replaced_on: MAY_EVES_ON,
      overtime: { enabled: true, weeklyThresholdHours, retainSupplements: true, rules: cleaningRulesBefore, ...rest },
    }),
  ),
];

/**
 * A version that predates Tidex's support for its agreement's daily limit, with the current
 * version's limit added. The limit carries the first day it is verified for, so days before it
 * still count weekly overtime only.
 */
export function withVerifiedDailyLimit<T extends { overtime?: unknown }>(version: T, current: { overtime?: unknown }): T {
  const { dailyThresholdHours, dailyThresholdFrom } = (current.overtime as OvertimeConfig | undefined) ?? {};
  const overtime = version.overtime as OvertimeConfig | null | undefined;
  if (dailyThresholdHours === undefined || !overtime?.enabled || overtime.dailyThresholdHours != null) return version;
  return { ...version, overtime: { ...overtime, dailyThresholdHours, ...(dailyThresholdFrom ? { dailyThresholdFrom } : {}) } };
}
