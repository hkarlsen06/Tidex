import { describe, expect, test } from "bun:test";
import {
  CATALOGUE_REVISION,
  exportCatalogue,
  overdueTariffs,
  holidayCalendarDue,
  requireCatalogueRevision,
  tariffCatalogue,
  validateCatalogue,
} from "../convex/lib/tariffCatalogue";
import {
  applyWeeklyOvertime,
  computeShift,
} from "../convex/lib/shared/payroll/calc";
import {
  ADD_ON_STACKING_GROUP_PREFIX,
  type WageSnapshot,
  type ShiftRow,
} from "../convex/lib/shared/payroll/types";
import { buildWagePeriods } from "../convex/lib/shared/payroll/periods";
import type { CatalogueEntry } from "../convex/lib/tariffCatalogue/model";
import { withPresentation } from "../convex/lib/tariffCatalogue/presentation";

function entry(id: string): CatalogueEntry {
  const result = tariffCatalogue.find((e) => e.type.id === id);
  if (!result) throw new Error(`Missing ${id}`);
  return result;
}
function supplement(
  id: string,
  date: string,
  start: string,
  end: string,
  level = 1,
) {
  const t = entry(id).version;
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  const periods = buildWagePeriods(
    start,
    end,
    day === 0 ? 7 : day,
    t.rates[String(level)],
    t.supplements.rules,
    date,
  );
  return periods.reduce(
    (sum, p) => sum + ((p.toMin - p.fromMin) / 60) * p.supplementRate,
    0,
  );
}
function overtimeOutcome(
  id: string,
  date: string,
  start: string,
  end: string,
  level = 1,
  /** The catalogue's own thresholds, not overtime from the first hour. */
  catalogueThresholds = false,
) {
  const t = entry(id).version;
  const wage: WageSnapshot = {
    id: "wage",
    user_id: "user",
    job_id: "job",
    from_date: null,
    hourly_wage: t.rates[String(level)],
    wage_level: level,
    tariff_type_id: id,
    supplements: t.supplements,
    overtime: catalogueThresholds ? t.overtime : { ...t.overtime, weeklyThresholdHours: 1 },
    tax_enabled: false,
    tax_percentage: 0,
    break_enabled: false,
    break_method: "none",
    break_threshold_hours: 0,
    break_deduction_minutes: 0,
  };
  const shift: ShiftRow = {
    id: "shift",
    user_id: "user",
    job_id: "job",
    shift_date: date,
    start_time: start,
    end_time: end,
  };
  return applyWeeklyOvertime(
    [{ ...shift, computed: computeShift(shift, {}, [], wage) }],
    { snapshotForShift: () => wage, effectiveJobIdForShift: () => "job" },
  )[0].computed;
}
describe("reviewed catalogue payroll outcomes", () => {
  test("cleaning apprentices receive the adult unskilled wage for overtime hours", () => {
    for (const id of ["cleaning_nho_apprentice", "cleaning_virke_apprentice"]) {
      const result = overtimeOutcome(id, "2026-11-09", "09:00", "11:00", 21);
      expect(result.wagePeriods.at(-1)?.baseRate).toBe(247.29);
      expect(result.wagePeriods.at(-1)?.totalRate).toBeCloseTo(370.935, 8);
    }
  });
  test("Handel retains holiday-eve pay during overtime but ordinary UB stops", () => {
    const holiday = overtimeOutcome(
      "handel_nho",
      "2027-03-27",
      "09:00",
      "11:00",
    );
    expect(holiday.wagePeriods.at(-1)?.totalRate).toBeCloseTo(489.5, 8);
    const ordinary = overtimeOutcome(
      "handel_nho",
      "2026-11-09",
      "18:00",
      "20:00",
    );
    expect(ordinary.wagePeriods.at(-1)?.totalRate).toBeCloseTo(293.7, 8);
  });
  test("Handel pays holiday-eve pay on top of ordinary UB except during overtime", () => {
    const level1 = entry("handel_nho").version.rates["1"];
    expect(supplement("handel_nho", "2027-03-27", "18:00", "19:00")).toBeCloseTo(
      level1 + 120,
      8,
    );
    expect(supplement("handel_nho", "2026-12-24", "18:00", "19:00")).toBeCloseTo(
      level1 + 22,
      8,
    );
    expect(supplement("handel_nho", "2026-12-24", "12:00", "13:00")).toBe(0);
    // Christmas Eve 2028 is a Sunday: Sunday UB all hour, eve pay from 13:15.
    expect(ordinaryGross("handel_nho", "2028-12-24", "13:00", "14:00")).toBeCloseTo(462.65, 2);
    // Whit Eve 2027 is a Saturday with 55 UB from 13:00, eve pay from 13:15.
    expect(ordinaryGross("handel_nho", "2027-05-15", "13:00", "14:00")).toBeCloseTo(397.65, 2);
    const overtime = overtimeOutcome("handel_nho", "2027-03-27", "17:00", "19:00");
    expect(overtime.wagePeriods[0].totalRate).toBeCloseTo(level1 * 2 + 65, 8);
    expect(overtime.wagePeriods.at(-1)?.totalRate).toBeCloseTo(level1 * 3, 8);
  });
  test("Butikk pays work after 13:00 on Christmas and New Year's Eve as 100% overtime", () => {
    expect(supplement("butikk_nho", "2026-12-24", "18:00", "19:00")).toBe(198.68);
    expect(supplement("butikk_nho", "2027-12-31", "13:00", "14:00")).toBe(198.68);
    expect(supplement("butikk_nho", "2026-12-24", "12:00", "13:00")).toBe(0);
    expect(supplement("butikk_nho", "2026-12-23", "18:00", "19:00")).toBe(21);
    const eve = overtimeOutcome("butikk_nho", "2026-12-24", "12:00", "14:00");
    expect(eve.wagePeriods.at(-1)?.totalRate).toBeCloseTo(397.36, 8);
    const ordinary = overtimeOutcome("butikk_nho", "2026-12-23", "12:00", "14:00");
    expect(ordinary.wagePeriods.at(-1)?.totalRate).toBeCloseTo(298.02, 8);
  });
  test("agreements with a fixed 9-hour day pay a 10-hour Monday's last hour as overtime", () => {
    const tenHours = (id: string) => overtimeOutcome(id, "2026-11-09", "08:00", "18:00", 1, true).overtimeMinutes;
    for (const id of ["hk_retail", "hk_kiosk", "hk_kiosk_355", "handel_nho", "energy_hk_virke", "energy_hk_virke_355", "cleaning_nho_375"]) {
      expect(tenHours(id)).toBe(60);
    }
    // These measure overtime against the work schedule, which Tidex doesn't know.
    for (const id of ["butikk_nho", "riksavtalen_hotel", "cleaning_virke_375", "ks_ch4_375"]) {
      expect(tenHours(id)).toBe(0);
    }
  });
  test("HK pays all work after 13:15 on the eves 100%, without evening or weekend pay", () => {
    const level1 = entry("hk_retail").version.rates["1"];
    expect(ordinaryGross("hk_retail", "2026-12-24", "10:00", "16:00")).toBeCloseTo(6 * level1 + 2.75 * level1, 2);
    expect(supplement("hk_retail", "2026-12-24", "18:00", "19:00")).toBeCloseTo(level1, 8);
    expect(supplement("hk_retail", "2026-12-24", "12:00", "13:15")).toBe(0);
    // Whit Eve 2027 is a Saturday, and Christmas Eve 2028 a Sunday, which pays 115 until 13:15.
    expect(supplement("hk_retail", "2027-05-15", "13:00", "14:00")).toBeCloseTo(0.25 * 45 + 0.75 * level1, 8);
    expect(ordinaryGross("hk_retail", "2028-12-24", "13:00", "14:00")).toBeCloseTo(level1 + 0.25 * 115 + 0.75 * level1, 2);
    // Easter Eve is an ordinary Saturday, and the day before a red day an ordinary weekday.
    expect(supplement("hk_retail", "2027-03-27", "13:00", "15:00")).toBe(90);
    expect(supplement("hk_retail", "2026-12-23", "18:00", "19:00")).toBe(22);
  });
  test("HK overtime after 13:15 on the eves is 100%, the same as other work then", () => {
    const level1 = entry("hk_retail").version.rates["1"];
    // The tenth hour falls after 13:15 on Christmas Eve and on an ordinary Wednesday.
    const last = (date: string) => overtimeOutcome("hk_retail", date, "06:00", "16:00", 1, true).wagePeriods.at(-1)?.totalRate;
    expect(last("2026-12-24")).toBeCloseTo(2 * level1, 8);
    expect(last("2026-12-23")).toBeCloseTo(1.5 * level1, 8);
    // Before 13:00 overtime keeps its weekday rate.
    const morning = overtimeOutcome("hk_retail", "2026-12-24", "09:00", "13:00");
    expect(morning.wagePeriods.at(-1)?.totalRate).toBeCloseTo(1.5 * level1, 8);
  });
  test("HK overtime is 100% from 13:00 on Saturdays and the days before a helligdag, and 50% before 13:00", () => {
    for (const id of ["hk_retail", "hk_kiosk", "hk_kiosk_355"]) {
      const level1 = entry(id).version.rates["1"];
      // The first hour of each shift is ordinary time, and the hour after it is overtime.
      const percent = (date: string, start: string, end: string) =>
        Math.round((overtimeOutcome(id, date, start, end).wagePeriods.at(-1)!.totalRate / level1 - 1) * 100);
      const day = (date: string) => [percent(date, "11:00", "13:00"), percent(date, "12:00", "14:00")];
      // Saturday 14 November 2026, and the Wednesdays before Maundy Thursday and Ascension Day.
      for (const date of ["2026-11-14", "2026-04-01", "2026-05-13", "2028-05-24"]) expect([id, date, ...day(date)]).toEqual([id, date, 50, 100]);
      // An ordinary Wednesday, and the days before 1 and 17 May, which section 3.3 names apart from the helligdager.
      for (const date of ["2026-11-11", "2026-04-30", "2027-04-30", "2028-05-16"]) expect([id, date, ...day(date)]).toEqual([id, date, 50, 50]);
    }
  });
  test("Riksavtalen overtime is 50%, and 100% from 21:00 to 06:00, on Sundays and holidays too", () => {
    for (const id of ["riksavtalen_hotel", "riksavtalen_guard_375", "riksavtalen_manual_375", "riksavtalen_other_355", "riksavtalen_guard_355", "riksavtalen_manual_355"]) {
      const wage = entry(id).version.rates["1"];
      // The second hour of each shift is overtime. It keeps the hour's ordinary supplements, so the
      // premium is what it pays above the same hour as ordinary time.
      const premium = (date: string, start: string, middle: string, end: string) =>
        Math.round(((overtimeOutcome(id, date, start, end).wagePeriods.at(-1)!.totalRate - ordinaryGross(id, date, middle, end)) / wage) * 100);
      const day = (date: string) => [premium(date, "03:00", "04:00", "05:00"), premium(date, "09:00", "10:00", "11:00"), premium(date, "21:00", "22:00", "23:00")];
      // A Tuesday, a Sunday, and Christmas Day 2026, which is a Friday.
      for (const date of ["2026-11-10", "2026-11-15", "2026-12-25"]) expect([id, date, ...day(date)]).toEqual([id, date, 100, 50, 100]);
      // Christmas Day keeps its 100% holiday pay beside the 50%.
      expect(overtimeOutcome(id, "2026-12-25", "09:00", "11:00").wagePeriods.at(-1)!.totalRate).toBeCloseTo(2.5 * wage, 8);
    }
  });
  test("Handel and cleaning pay 50% overtime on 30 April and 16 May, and 100% on the days before a helligdag", () => {
    const cleaning = ["nho", "virke"].flatMap((employer) => ["375", "355", "336", "apprentice"].map((kind) => `cleaning_${employer}_${kind}`));
    for (const id of ["handel_nho", ...cleaning]) {
      const level = id.endsWith("apprentice") ? 21 : 1;
      const overtime = entry(id).version.overtime;
      const base = overtime.baseRate ?? entry(id).version.rates[String(level)];
      // The second hour is overtime, 14:00 to 15:00.
      const hour = (date: string) => overtimeOutcome(id, date, "13:00", "15:00", level).wagePeriods.at(-1)!.totalRate;
      // Thursday 30 April 2026, Friday 30 April 2027 and Tuesday 16 May 2028 pay what an ordinary Tuesday does.
      const ordinary = hour("2026-11-10");
      for (const date of ["2026-04-30", "2027-04-30", "2028-05-16"]) expect([id, date, hour(date)]).toEqual([id, date, ordinary]);
      // The Wednesdays before Maundy Thursday and Ascension Day pay 100% instead of 50%.
      for (const date of ["2026-04-01", "2026-05-13"]) expect(hour(date) - ordinary).toBeCloseTo(0.5 * base * (overtime.premiumBaseMultiplier ?? 1), 8);
    }
  });
  test("HK pays the Sunday rate on the red days Virke's guidance names", () => {
    const red = ["2026-12-25", "2026-12-26", "2027-01-01", "2027-03-25", "2027-03-26", "2027-03-28", "2027-03-29", "2027-05-01", "2027-05-17"];
    for (const date of red) expect([date, supplement("hk_retail", date, "10:00", "18:00")]).toEqual([date, 8 * 115]);
    // The Sunday rate replaces evening and Saturday pay.
    expect(supplement("hk_retail", "2026-12-26", "18:00", "20:00")).toBe(230);
    // A New Year's Eve night keeps 100% until midnight.
    expect(supplement("hk_retail", "2026-12-31", "22:00", "02:00")).toBeCloseTo(2 * entry("hk_retail").version.rates["1"] + 2 * 115, 8);
    // Ascension Day and Whit Monday have no source. In 2027 Whit Monday is 17 May, which has.
    for (const date of ["2027-05-06", "2026-05-25", "2028-06-05"]) expect(supplement("hk_retail", date, "10:00", "18:00")).toBe(0);
    // Overtime on a red day is 100% without the Sunday rate.
    const overtime = overtimeOutcome("hk_retail", "2026-12-25", "08:00", "20:00", 1, true);
    expect(overtime.overtimeMinutes).toBe(180);
    expect(overtime.wagePeriods.at(-1)?.totalRate).toBeCloseTo(2 * entry("hk_retail").version.rates["1"], 8);
  });
  test("kiosk pays 45 kr from 21:00 Monday to Saturday and 110 kr for every hour from midnight to 06:00", () => {
    // Tuesday 8 and Saturday 12 December 2026: no early evening or Saturday afternoon pay.
    expect(supplement("hk_kiosk", "2026-12-08", "18:00", "21:00")).toBe(0);
    expect(supplement("hk_kiosk", "2026-12-08", "21:00", "24:00")).toBe(135);
    expect(supplement("hk_kiosk", "2026-12-12", "13:00", "21:00")).toBe(0);
    expect(supplement("hk_kiosk", "2026-12-12", "21:00", "24:00")).toBe(135);
    expect(supplement("hk_kiosk", "2026-12-08", "22:00", "06:00")).toBe(2 * 45 + 6 * 110);
    // Saturday night into Sunday: the appendix doesn't say night and Sunday pay add up, so only the higher is paid.
    expect(supplement("hk_kiosk", "2026-12-12", "22:00", "06:00")).toBe(2 * 45 + 6 * 115);
    expect(supplement("hk_kiosk", "2026-12-13", "10:00", "12:00")).toBe(230);
    // Christmas Day 2026 is a Friday: holiday pay replaces night and evening pay.
    expect(supplement("hk_kiosk", "2026-12-25", "00:00", "06:00")).toBe(6 * 115);
    expect(supplement("hk_kiosk", "2026-12-25", "21:00", "24:00")).toBe(3 * 115);
    // The retail agreement itself has no night pay after midnight.
    expect(supplement("hk_retail", "2026-12-08", "00:00", "06:00")).toBe(0);
  });
  test("kiosk pays 115 kr on public holidays and Easter Eve, and after 13:15 on the other eves", () => {
    // Maundy Thursday, Easter Eve, Ascension Day and Whit Monday, which is also 17 May, in 2027.
    for (const date of ["2027-03-25", "2027-03-27", "2027-05-06", "2027-05-17", "2027-05-01"]) {
      expect(supplement("hk_kiosk", date, "10:00", "12:00")).toBe(230);
    }
    expect(supplement("hk_kiosk", "2026-12-24", "12:00", "15:00")).toBeCloseTo(1.75 * 115, 8);
    expect(supplement("hk_kiosk", "2026-12-31", "13:00", "16:00")).toBeCloseTo(2.75 * 115, 8);
    expect(supplement("hk_kiosk", "2027-05-15", "12:00", "16:00")).toBeCloseTo(2.75 * 115, 8);
    // Christmas Day and New Year's Day on a weekday are holidays that pay too.
    expect(supplement("hk_kiosk", "2026-12-25", "10:00", "12:00")).toBe(230);
    expect(supplement("hk_kiosk", "2027-01-01", "10:00", "12:00")).toBe(230);
    expect(supplement("hk_kiosk", "2027-12-26", "10:00", "12:00")).toBe(230);
    // An ordinary weekday pays nothing before 21:00.
    expect(supplement("hk_kiosk", "2026-12-28", "10:00", "12:00")).toBe(0);
  });
  test("kiosk overtime keeps night and Sunday pay but not the 45 kr for ordinary evening hours", () => {
    const level1 = entry("hk_kiosk").version.rates["1"];
    expect(overtimeOutcome("hk_kiosk", "2026-12-08", "20:00", "23:00").wagePeriods.at(-1)?.totalRate).toBeCloseTo(level1 * 2, 8);
    expect(overtimeOutcome("hk_kiosk", "2026-12-08", "23:00", "02:00").wagePeriods.at(-1)?.totalRate).toBeCloseTo(level1 * 2 + 110, 8);
    expect(overtimeOutcome("hk_kiosk", "2026-12-13", "10:00", "12:00").wagePeriods.at(-1)?.totalRate).toBeCloseTo(level1 * 2 + 115, 8);
  });
  test("kiosk rates add the seniority supplement to the retail minimum", () => {
    const retail = entry("hk_retail").version.rates;
    const kiosk = entry("hk_kiosk").version.rates;
    expect(kiosk["1"]).toBe(retail["1"]);
    expect(kiosk["302"]).toBeCloseTo(retail["2"] + 5, 8);
    expect(kiosk["-201"]).toBeCloseTo(retail["-1"] + 3, 8);
    // Section 3.4 divides the same monthly pay by 35.5 x 4 1/3 hours: 31694 / 153.83 for level 1.
    expect(entry("hk_kiosk_355").version.rates["1"]).toBe(206.03);
    expect(entry("hk_kiosk_355").version.rates["106"]).toBe(288.95);
  });
  test("Grossist qualified categories add 12 kr to the adult and foreman rates on every schedule", () => {
    for (const id of ["grossist_virke_1", "grossist_virke_2", "grossist_virke_3"]) {
      const rates = entry(id).version.rates;
      expect(rates["11"] - rates["1"]).toBeCloseTo(12, 8);
      expect(rates["12"] - rates["2"]).toBeCloseTo(12, 8);
    }
    expect(entry("grossist_virke_1").version.rates["11"]).toBe(292.72);
  });
  test("reduced weeks convert the wage and add the fagbrev supplement unconverted", () => {
    const fagbrev = (id: string, level: number) =>
      entry(id).version.rates[String(level + 10)] - entry(id).version.rates[String(level)];
    for (const id of ["energy_hk_virke", "energy_hk_virke_355"])
      for (const level of [1, 6]) expect(fagbrev(id, level)).toBeCloseTo(10, 8);
    for (const employer of ["nho", "virke"])
      for (const week of ["375", "355", "336"])
        for (const level of [1, 4]) expect(fagbrev(`cleaning_${employer}_${week}`, level)).toBeCloseTo(15.5, 8);
    expect(entry("energy_hk_virke_355").version.rates["11"]).toBeCloseTo(217.13, 2);
    expect(entry("cleaning_nho_355").version.rates["11"]).toBeCloseTo(276.71, 2);
    expect(entry("cleaning_virke_336").version.rates["11"]).toBeCloseTo(291.5, 2);
  });
  test("Riksavtalen pays no weekend UB on a Saturday holiday eve, before or after 15:00", () => {
    expect(supplement("riksavtalen_hotel", "2027-05-15", "14:00", "16:00")).toBe(215.29);
    expect(supplement("riksavtalen_hotel", "2027-05-08", "14:00", "16:00")).toBe(63.04);
  });
  test("security apprentices receive half adult supplements within their training plan", () => {
    const id = "vekter_apprentice_375";
    const wage = entry(id).version.rates["21"];
    expect(
      wage + supplement(id, "2026-11-08", "22:00", "23:00", 21),
    ).toBeCloseTo(142.29, 8);
    expect(supplement(id, "2026-12-25", "12:00", "13:00", 21)).toBeCloseTo(
      40008.29 / 162.5 / 2,
      8,
    );
  });
  test("energy holiday-eve pay begins at fifteen and morning overtime switches at six", () => {
    expect(supplement("energy_hk_virke", "2027-03-27", "10:00", "11:00")).toBe(
      0,
    );
    expect(supplement("energy_hk_virke", "2027-03-27", "15:00", "16:00")).toBe(
      196.08,
    );
    const morning = overtimeOutcome(
      "energy_hk_virke",
      "2026-11-09",
      "05:00",
      "07:00",
    );
    expect(morning.wagePeriods.at(-1)?.totalRate).toBeCloseTo(294.12, 8);
  });
  test("Riks night guards starting after holiday midnight keep premium through the whole shift", () => {
    expect(
      supplement("riksavtalen_guard_375", "2027-01-02", "00:00", "08:00"),
    ).toBeCloseTo(215.29 * 8, 8);
    expect(
      supplement("riksavtalen_guard_375", "2027-01-02", "22:00", "02:00"),
    ).toBeCloseTo(31.52 * 2 + 43.94 * 2, 8);
  });

  test("Riksavtalen evening and night boundaries use the correct role", () => {
    expect(
      supplement("riksavtalen_hotel", "2026-11-09", "18:00", "19:00"),
    ).toBe(0);
    expect(
      supplement("riksavtalen_hotel", "2026-11-09", "22:00", "23:00"),
    ).toBe(16.59);
    expect(
      supplement("riksavtalen_hotel", "2026-11-10", "02:00", "03:00"),
    ).toBe(58.04);
    expect(
      supplement("riksavtalen_guard_375", "2026-11-10", "02:00", "03:00"),
    ).toBe(43.94);
    expect(
      supplement("riksavtalen_manual_375", "2026-11-10", "02:00", "03:00"),
    ).toBeCloseTo(43.94 + 24.87, 8);
  });
  test("Riksavtalen holiday premium follows the shift start across midnight", () => {
    expect(
      supplement("riksavtalen_hotel", "2026-12-25", "23:00", "02:00"),
    ).toBeCloseTo(215.29 * 3, 8);
    expect(
      supplement("riksavtalen_hotel", "2026-12-31", "22:00", "02:00"),
    ).toBeCloseTo(215.29 * 4, 8);
  });
  test("security night and weekend payments coexist and qualification is in base pay", () => {
    expect(
      supplement("vekteroverenskomst", "2026-11-08", "22:00", "23:00"),
    ).toBe(76);
    expect(entry("vekter_355").version.rates["1"]).toBe(260.08);
    expect(entry("vekter_336").version.rates["11"]).toBeCloseTo(
      274.81 + 14.5,
      8,
    );
  });
  test("security retains night and weekend entitlements during their applicable overtime", () => {
    expect(
      overtimeOutcome("vekteroverenskomst", "2026-11-09", "21:00", "23:00")
        .gross,
    ).toBe(671.55);
    expect(
      overtimeOutcome("vekteroverenskomst", "2026-11-08", "21:00", "23:00")
        .gross,
    ).toBe(890.66);
  });
  test("cleaning night entitlement continues during premium hours", () => {
    expect(
      overtimeOutcome("cleaning_nho_375", "2026-11-09", "21:00", "23:00").gross,
    ).toBe(799.87);
    expect(
      overtimeOutcome("cleaning_virke_375", "2026-11-09", "21:00", "23:00")
        .gross,
    ).toBe(799.87);
  });
  test("KS and PBL holiday-eve overtime uses1331/3 instead of the weekday premium", () => {
    for (const id of ["ks_ch4_375", "pbl_day"]) {
      const result = overtimeOutcome(id, "2026-12-24", "11:00", "13:00");
      expect(result.wagePeriods.at(-1)?.supplementRate).toBeCloseTo(
        (((entry(id).version.rates["1"] * 1950) / 1850) * 4) / 3,
        8,
      );
    }
  });
  test("statutory hospitality does not inherit Riksavtalen UB", () => {
    expect(
      supplement("hospitality_allmenngjort", "2026-11-08", "22:00", "23:00"),
    ).toBe(0);
    expect(entry("hospitality_allmenngjort").version.rates["1"]).toBe(215.29);
  });
  test("generally applied minimums carry the rates in force from 6 November 2026", () => {
    const expected: Record<string, Record<string, number>> = {
      bygg_allmenngjort: { "-1": 169.91, "1": 250.63, "2": 260.45, "3": 276.48 },
      renhold_allmenngjort: { "-1": 196.05, "1": 247.29 },
      hospitality_allmenngjort: { "-3": 153.08, "-1": 162.58, "-2": 176.84, "1": 215.29 },
      automotive_allmenngjort: { "1": 223.5, "2": 228, "3": 249, "4": 257 },
      freight_allmenngjort: { "1": 244.5 },
      coach_allmenngjort: { "1": 229.62 },
      shipyard_allmenngjort: { "1": 211.49, "2": 221.95, "3": 232.55 },
      electrical_allmenngjort_375: { "1": 254.27, "2": 282.95 },
    };
    for (const [id, rates] of Object.entries(expected)) {
      const { version } = entry(id);
      expect(version.rates).toEqual(rates);
      expect(version.legal_effective_date).toBe("2026-11-06");
    }
    for (const [id, factor] of [
      ["electrical_allmenngjort_365", 1.0274],
      ["electrical_allmenngjort_355", 1.0563],
      ["electrical_allmenngjort_336", 1.1161],
    ] as const) {
      expect(entry(id).version.rates["1"]).toBeCloseTo(254.27 * factor, 8);
      expect(entry(id).version.rates["2"]).toBeCloseTo(282.95 * factor, 8);
    }
  });
  test("agriculture minimums carry the rates in force from 22 December 2026", () => {
    const expected: Record<string, Record<string, number>> = {
      agriculture_seasonal_allmenngjort: { "-1": 153.4, "1": 173.4, "2": 178.9, "3": 193.3 },
      agriculture_permanent_allmenngjort: { "-1": 162.9, "1": 193.3, "2": 207.8 },
      agriculture_relief_allmenngjort: { "1": 193.3, "2": 207.8 },
    };
    for (const [id, rates] of Object.entries(expected)) {
      const { version } = entry(id);
      expect(version.rates).toEqual(rates);
      // The 2024 regulation's lower rates applied until 21 December, so the new ones must not
      // reach an entry dated before the regulation of 8 December 2026 took effect.
      expect(version.legal_effective_date).toBe("2026-12-22");
      expect(version.effective_date).toBe("2026-12-22");
    }
    // A relief worker's Sunday hour: 193.30 plus 25%.
    expect(
      supplement("agriculture_relief_allmenngjort", "2026-12-27", "10:00", "11:00"),
    ).toBeCloseTo(48.325, 8);
  });
  test("retail agreements have distinct Saturday payments", () => {
    expect(supplement("hk_retail", "2026-11-07", "16:00", "17:00")).toBe(55);
    expect(supplement("handel_nho", "2026-11-07", "16:00", "17:00")).toBe(65);
    expect(supplement("butikk_nho", "2026-11-07", "16:00", "17:00")).toBe(84);
  });
  test("KS uses October supplement floors and annual salary conversion", () => {
    expect(entry("ks_ch4_375").version.rates["1"]).toBeCloseTo(
      418600 / 1950,
      10,
    );
    expect(supplement("ks_ch4_355", "2026-11-07", "18:00", "19:00")).toBe(
      73 + 60,
    );
    expect(supplement("ks_ch4_355", "2026-11-09", "22:00", "23:00")).toBe(70);
    expect(entry("ks_ch4_355").version.overtime.enabled).toBe(false);
  });
  test("PBL converts each published annual salary without assuming a KS table", () => {
    expect(entry("pbl_day").version.rates["1"]).toBeCloseTo(420500 / 1950, 10);
    expect(entry("pbl_day").version.rates["11"]).toBeCloseTo(478400 / 1950, 10);
    expect(entry("pbl_day").version.overtime.premiumBaseMultiplier).toBe(
      1950 / 1850,
    );
  });
});
function ordinaryGross(id: string, date: string, start: string, end: string) {
  const t = entry(id).version;
  const wage: WageSnapshot = {
    id: "wage",
    user_id: "user",
    job_id: "job",
    from_date: null,
    hourly_wage: t.rates["1"],
    wage_level: 1,
    tariff_type_id: id,
    supplements: t.supplements,
    overtime: { ...t.overtime, enabled: false },
    tax_enabled: false,
    tax_percentage: 0,
    break_enabled: false,
    break_method: "none",
    break_threshold_hours: 0,
    break_deduction_minutes: 0,
  };
  const shift: ShiftRow = {
    id: "shift",
    user_id: "user",
    job_id: "job",
    shift_date: date,
    start_time: start,
    end_time: end,
  };
  return computeShift(shift, {}, [], wage).gross;
}
describe("catalogue stacking groups", () => {
  test("no catalogue supplement takes a group meant for a user's own rules", () => {
    for (const { type, version } of tariffCatalogue)
      for (const rule of [
        ...version.supplements.rules,
        ...(version.overtime.retainedSupplements ?? []),
      ]) {
        expect(rule.stackingGroup, type.id).not.toBe("");
        expect(
          rule.stackingGroup?.startsWith(ADD_ON_STACKING_GROUP_PREFIX) ?? false,
          type.id,
        ).toBe(false);
      }
    for (const group of ["", `${ADD_ON_STACKING_GROUP_PREFIX}1`]) {
      const copy = structuredClone(tariffCatalogue);
      copy[0].version.supplements.rules[0].stackingGroup = group;
      expect(() => validateCatalogue(copy)).toThrow("user's group");
    }
  });
  // Weekday evening, Saturday, Sunday, overnight, Christmas Day and Christmas
  // Eve at level 1, then the Saturday and Christmas Eve shifts with one hour
  // before overtime. Captured from the catalogue before Handel's eve rules got a group.
  // Handel's Christmas Eve shift since gained two hours of evening UB, 44.00.
  // Butikk's Christmas Eve shift since pays 100% overtime from 13:00.
  // HK's Christmas Day shift since pays the Sunday rate, and its Christmas Eve shift 100% from 13:15.
  // HK's overtime on the Saturday and on Christmas Eve since pays 100% from 13:00.
  const shifts: [string, string, string][] = [
    ["2026-11-09", "17:00", "23:00"],
    ["2026-11-14", "12:00", "20:00"],
    ["2026-11-15", "10:00", "14:00"],
    ["2026-11-10", "22:00", "06:00"],
    ["2026-12-25", "10:00", "18:00"],
    ["2026-12-24", "12:00", "20:00"],
  ];
  const pinnedPay: [string, ...number[]][] = [
    ["hk_retail", 1326.24, 2035.32, 1240.16, 1650.32, 2480.32, 2876.84, 2925.6, 2925.6],
    ["renhold_allmenngjort", 1541.74, 1978.32, 989.16, 2210.32, 1978.32, 1978.32, 2670.73, 2670.73],
    ["riksavtalen_hotel", 1324.92, 1911.44, 987.24, 2103.74, 3444.64, 2798.77, 2664.96, 3552.29],
    ["riksavtalen_guard_375", 1324.92, 1911.44, 987.24, 2019.14, 3444.64, 2798.77, 2664.96, 3552.29],
    ["riksavtalen_manual_375", 1324.92, 1911.44, 987.24, 2168.36, 3444.64, 2798.77, 2664.96, 3552.29],
    ["riksavtalen_other_355", 1396.2, 2006.48, 1034.76, 2198.78, 3634.72, 2953.21, 2801.58, 3748.31],
    ["riksavtalen_guard_355", 1396.2, 2006.48, 1034.76, 2114.18, 3634.72, 2953.21, 2801.58, 3748.31],
    ["riksavtalen_manual_355", 1396.2, 2006.48, 1034.76, 2263.4, 3634.72, 2953.21, 2801.58, 3748.31],
    ["handel_nho", 1330.8, 2111.4, 1263.2, 1656.4, 1566.4, 2932.05, 2937, 4258.65],
    ["butikk_nho", 1339.08, 2051.44, 794.72, 1673.44, 1589.44, 2980.2, 2980.2, 2980.2],
    ["energy_hk_virke", 1256.48, 1623.64, 882.32, 1804.64, 3137.28, 2549.04, 2254.92, 3235.32],
    ["energy_hk_virke_355", 1322.76, 1712.01, 926.51, 1893.01, 3314.02, 2692.64, 2381.95, 3417.59],
    ["grossist_virke_1", 1684.32, 2358.05, 1122.88, 2807.2, 2245.76, 2245.76, 4126.58, 3228.28],
    ["grossist_virke_2", 2076.56, 2768.75, 1384.37, 2768.75, 2768.75, 2768.75, 2768.75, 2768.75],
    ["grossist_virke_3", 2312.97, 3083.96, 1541.98, 3083.96, 3083.96, 3083.96, 3083.96, 3083.96],
    ["agriculture_relief_allmenngjort", 1159.8, 1933, 966.5, 1546.4, 1933, 1933, 2474.24, 2474.24],
    ["electrical_allmenngjort_365", 1826.78, 2435.71, 1217.85, 2435.71, 2435.71, 2435.71, 3350.04, 3350.04],
    ["electrical_allmenngjort_355", 2028, 2704.01, 1352, 2704.01, 2704.01, 2704.01, 3644.05, 3644.05],
    ["electrical_allmenngjort_336", 2119.23, 2825.66, 1412.82, 2825.66, 2825.66, 2825.66, 3818.92, 3818.92],
    ["fish_processing_allmenngjort_2", 1699.85, 2266.46, 1133.23, 2266.46, 2266.46, 2266.46, 2927.52, 2927.52],
    ["fish_processing_allmenngjort_3", 1770.68, 2360.9, 1180.45, 2360.9, 2360.9, 2360.9, 3021.95, 3021.95],
  ];
  test("pinned agreement shifts keep their pay", () => {
    for (const [id, ...expected] of pinnedPay) {
      const actual = [
        ...shifts.map(([date, start, end]) =>
          ordinaryGross(id, date, start, end),
        ),
        overtimeOutcome(id, ...shifts[1]).gross,
        overtimeOutcome(id, ...shifts[5]).gross,
      ];
      expect([id, ...actual]).toEqual([id, ...expected]);
    }
  });
});
describe("agreement selection metadata", () => {
  test("every published variant can be selected by its family and answers alone", () => {
    for (const { type } of tariffCatalogue) {
      const selected = type.presentation;
      if (!selected) throw new Error(`Missing presentation for ${type.id}`);
      const matching = tariffCatalogue.filter(({ type: candidate }) => {
        const presentation = candidate.presentation;
        return (
          presentation?.family_id === selected.family_id &&
          selected.options.every((answer) =>
            presentation.options.some(
              (option) =>
                option.dimension_id === answer.dimension_id &&
                option.value === answer.value,
            ),
          )
        );
      });
      expect(matching.map(({ type }) => type.id)).toEqual([type.id]);
    }
  });

  test("hotel workweek and night role remain independent choices within one agreement", () => {
    const hotel = tariffCatalogue.filter(
      ({ type }) => type.presentation?.family_id === "riksavtalen",
    );
    const weeks = new Set(
      hotel.flatMap(
        ({ type }) =>
          type.presentation?.options
            .filter((option) => option.dimension_id === "week")
            .map((option) => option.value) ?? [],
      ),
    );
    for (const week of weeks) {
      const variants = hotel.filter(({ type }) =>
        type.presentation?.options.some(
          (option) => option.dimension_id === "week" && option.value === week,
        ),
      );
      expect(
        new Set(
          variants.flatMap(
            ({ type }) =>
              type.presentation?.options
                .filter((option) => option.dimension_id === "night_role")
                .map((option) => option.value) ?? [],
          ),
        ),
      ).toEqual(new Set(["other", "guard", "manual"]));
    }
  });

  test("apprentice selection exposes only the published workweek and changes category meaning", () => {
    for (const id of [
      "cleaning_nho_apprentice",
      "cleaning_virke_apprentice",
      "vekter_apprentice_375",
    ]) {
      const apprentice = entry(id).type.presentation;
      if (!apprentice) throw new Error(`Missing ${id}`);
      const family = tariffCatalogue.filter(
        ({ type }) => type.presentation?.family_id === apprentice.family_id,
      );
      const apprenticeOptions = family.filter(({ type }) =>
        type.presentation?.options.some(
          (option) =>
            option.dimension_id === "employment" &&
            option.value === "apprentice",
        ),
      );
      expect(apprenticeOptions.map(({ type }) => type.id)).toEqual([id]);
      expect(apprentice.options.map((option) => option.dimension_id)).toEqual([
        "employment",
        "week",
      ]);
      expect(
        apprentice.options.find((option) => option.dimension_id === "week")
          ?.value,
      ).toBe("37.5");
      for (const { type } of family.filter(({ type }) => type.id !== id)) {
        expect(type.presentation?.category_group).not.toBe(
          apprentice.category_group,
        );
      }
    }
  });

  test("statutory minima and employer agreements cannot be mistaken for the same agreement", () => {
    const ids = [
      "cleaning_nho_375",
      "cleaning_virke_375",
      "renhold_allmenngjort",
    ];
    expect(
      new Set(ids.map((id) => entry(id).type.presentation?.family_id)).size,
    ).toBe(ids.length);
    expect(entry("renhold_allmenngjort").type.presentation?.kind).toBe(
      "statutory",
    );
    expect(entry("cleaning_nho_375").type.presentation?.kind).toBe("agreement");
    expect(
      entry("hospitality_allmenngjort").type.presentation?.family_id,
    ).not.toBe(entry("riksavtalen_hotel").type.presentation?.family_id);
  });

  test("agriculture coverage is chosen within one family without reusing seasonal category meanings", () => {
    const seasonal = entry("agriculture_seasonal_allmenngjort").type
      .presentation;
    const permanent = entry("agriculture_permanent_allmenngjort").type
      .presentation;
    const relief = entry("agriculture_relief_allmenngjort").type.presentation;
    expect(seasonal?.family_id).toBe(permanent?.family_id);
    expect(relief?.family_id).toBe(permanent?.family_id);
    expect(seasonal?.category_group).not.toBe(permanent?.category_group);
  });

  test("adding presentation preserves stored identifiers and the complete monetary contract", () => {
    for (const published of tariffCatalogue) {
      const unannotated = structuredClone(published);
      delete unannotated.type.presentation;
      const before = structuredClone(unannotated);
      const annotated = withPresentation(unannotated);
      const { presentation, ...type } = annotated.type;
      expect(presentation).toBeDefined();
      expect({ ...annotated, type }).toEqual(before);
      expect(unannotated).toEqual(before);
    }
  });

  test("ambiguous, inconsistent and untranslated selections cannot be published", () => {
    for (const mutate of [
      (entries: CatalogueEntry[]) => {
        delete entries[0].type.presentation;
      },
      (entries: CatalogueEntry[]) => {
        Object.assign(entries[0].type.presentation ?? {}, { kind: "unknown" });
      },
      (entries: CatalogueEntry[]) => {
        Object.assign(entries[0].type.presentation ?? {}, { name_nb: " " });
      },
      (entries: CatalogueEntry[]) => {
        const hotel = entries.find(
          ({ type }) => type.id === "riksavtalen_guard_375",
        )?.type.presentation;
        if (!hotel) throw new Error("Missing hotel");
        hotel.name_en = "Different family name";
      },
      (entries: CatalogueEntry[]) => {
        const hotel = entries.find(
          ({ type }) => type.id === "riksavtalen_guard_375",
        )?.type.presentation;
        if (!hotel) throw new Error("Missing hotel");
        hotel.options.reverse();
      },
      (entries: CatalogueEntry[]) => {
        const hotel = entries.find(
          ({ type }) => type.id === "riksavtalen_hotel",
        )?.type.presentation;
        if (!hotel) throw new Error("Missing hotel");
        hotel.options.push(hotel.options[0]);
      },
      (entries: CatalogueEntry[]) => {
        const hotel = entries.find(
          ({ type }) => type.id === "riksavtalen_guard_375",
        )?.type.presentation;
        const ordinary = entries.find(
          ({ type }) => type.id === "riksavtalen_hotel",
        )?.type.presentation;
        if (!hotel || !ordinary) throw new Error("Missing hotel");
        hotel.options = ordinary.options;
      },
      (entries: CatalogueEntry[]) => {
        const hotel = entries.find(
          ({ type }) => type.id === "riksavtalen_guard_375",
        )?.type.presentation;
        if (!hotel) throw new Error("Missing hotel");
        hotel.options[0].value_en = " ";
      },
      (entries: CatalogueEntry[]) => {
        const hotel = entries.find(
          ({ type }) => type.id === "riksavtalen_guard_375",
        );
        if (!hotel) throw new Error("Missing hotel");
        hotel.version.categories[0].label_nb = "Different category meaning";
      },
    ]) {
      const copy = structuredClone(tariffCatalogue);
      mutate(copy);
      expect(() => validateCatalogue(copy)).toThrow();
    }
  });
});

describe("catalogue trust boundaries", () => {
  test("duplicate categories and missing rates cannot be published", () => {
    const duplicate = structuredClone(tariffCatalogue);
    duplicate[0].version.categories.push(duplicate[0].version.categories[0]);
    expect(() => validateCatalogue(duplicate)).toThrow();
    const missing = structuredClone(tariffCatalogue);
    delete missing[0].version.rates["1"];
    expect(() => validateCatalogue(missing)).toThrow();
  });
  test("invalid money, times and provenance dates cannot be published", () => {
    for (const mutate of [
      (e: CatalogueEntry) => {
        e.version.rates["1"] = NaN;
      },
      (e: CatalogueEntry) => {
        e.version.supplements.rules[0].from = "25:00";
      },
      (e: CatalogueEntry) => {
        e.version.verified_on = "2026-02-30";
      },
    ]) {
      const copy = structuredClone(tariffCatalogue);
      mutate(copy[0]);
      expect(() => validateCatalogue(copy)).toThrow();
    }
  });
  test("unknown revisions fail instead of returning another agreement", () => {
    expect(() => requireCatalogueRevision("2025")).toThrow();
    expect(() => requireCatalogueRevision(CATALOGUE_REVISION)).not.toThrow();
  });
  test("overdue source reviews are visible and do not invent new rates", () => {
    expect(overdueTariffs("2026-11-06")).toEqual([]);
    expect(overdueTariffs("2026-12-01")).toEqual([]);
    expect(overdueTariffs("2027-02-28")).toEqual([]);
    expect(overdueTariffs("2027-03-01").length).toBe(tariffCatalogue.length);
    expect(holidayCalendarDue("2027-12-30")).toBe(false);
    expect(holidayCalendarDue("2027-12-31")).toBe(true);
    expect(
      exportCatalogue().versions.find((v) => v.tariff_type_id === "hk_retail")
        ?.rates["6"],
    ).toBe(271.64);
  });
  test("UI fixture is exactly the reviewed export", async () => {
    const fixture = await Bun.file(
      new URL(
        "../../ios/TidexApp/Storage/Testing/TariffCatalogueFixture.json",
        import.meta.url,
      ),
    ).json();
    expect(fixture).toEqual(exportCatalogue());
  });
});
