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
];

/**
 * The first day a daily overtime limit is verified for each agreement, where that is earlier than
 * the current version's legal effective date. Entries for earlier periods get the limit only from
 * these dates. HK–Virke's Landsoverenskomst has had the part-time 9-hour rule since at least
 * 2016–2018 (§ 3.1), and Energistasjonsoverenskomsten since at least 2024–2026.
 */
export const dailyOvertimeSince: Record<string, string> = {
  hk_retail: "2016-04-01",
  hk_kiosk: "2016-04-01",
  hk_kiosk_355: "2016-04-01",
  energy_hk_virke: "2024-04-01",
  energy_hk_virke_355: "2024-04-01",
};

/** The first day the current version's daily limit applies, for entries from earlier periods. */
export const dailyLimitSince = (current: { tariff_type_id: string; legal_effective_date: string }) =>
  dailyOvertimeSince[current.tariff_type_id] ?? current.legal_effective_date;

/**
 * A version that predates Tidex's support for its agreement's daily limit, with the limit added
 * when the version starts on or after the limit's verified date.
 */
export function withVerifiedDailyLimit<T extends { effective_date: string; overtime?: unknown }>(
  version: T,
  current: { tariff_type_id: string; legal_effective_date: string; overtime?: unknown },
): T {
  const daily = (current.overtime as OvertimeConfig | undefined)?.dailyThresholdHours;
  const overtime = version.overtime as OvertimeConfig | null | undefined;
  if (daily === undefined || !overtime?.enabled || overtime.dailyThresholdHours != null) return version;
  if (version.effective_date < dailyLimitSince(current)) return version;
  return { ...version, overtime: { ...overtime, dailyThresholdHours: daily } };
}
