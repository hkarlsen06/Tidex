import type { SupplementRule } from "../shared/payroll/types";
import { hkAfternoonOvertime } from "./existing";
import {
  allDays,
  calendars,
  standardOvertime,
  tariff,
  type CategoryInput,
  type CatalogueEntry,
} from "./model";

// Bransjebestemmelser for kiosker, pages 75-76 of Landsoverenskomsten 2026-2028 (Virke-HK).
// The appendix replaces sections 1.1.1, 2.8, 2.17 and 14.3 of the retail agreement and adds a
// seniority supplement to section 14.1. docs/tariffs/source-interpretations.md records the readings.

const agreement =
  "https://www.virke.no/globalassets/6.tariff-og-lonn/protokoller-og-lonnssatser/landsoverenskomsten-hk/landsoverenskomsten-2026-2028-virke-hk2.pdf";
const overview = "https://www.virke.no/tariff-og-lonn/finn-tariffavtale/landsoverenskomsten-hk/";
const VERIFIED_ON = "2026-12-16";

const levels = [
  { level: -1, en: "Under 16", nb: "Under 16 år" },
  { level: -2, en: "16–17 years", nb: "16–17 år" },
  ...[1, 2, 3, 4, 5, 6].map((level) => ({ level, en: `Level ${level}`, nb: `Trinn ${level}` })),
];
/** Section 14.1 minimum monthly pay from 1 April 2026, in the order of `levels`. */
const monthly = [22167, 22653, 31694, 31831, 32169, 33077, 35963, 44142];

/**
 * Section 3.4 finds the hourly rate by dividing monthly pay by the average weekly hours times 4 1/3.
 * For 37.5 hours that reproduces the hourly table Virke publishes. Section 2.20 counts 35.5 hours a
 * week as a full-time position, so the same monthly pay is spread over 153.83 hours.
 */
function hourlyRates(week: number): number[] {
  return monthly.map((pay) => Math.round((pay * 300) / (week * 13)) / 100);
}

/** Section 6: kroner per hour on top of the minimum after 1, 2 and 3 years in the company. */
const seniority = [
  { years: 0, add: 0, en: "under 1 year in the company", nb: "under 1 år i bedriften" },
  { years: 1, add: 2, en: "1 year in the company", nb: "1 år i bedriften" },
  { years: 2, add: 3, en: "2 years in the company", nb: "2 år i bedriften" },
  { years: 3, add: 5, en: "3 years or more in the company", nb: "3 år eller mer i bedriften" },
];

/** Level codes keep the retail level and add 100 per seniority step: level 2 after 3 years is 302. */
export function kioskLevel(level: number, years: number): number {
  return level + Math.sign(level) * 100 * years;
}

function categories(hourly: number[]): CategoryInput[] {
  return levels.flatMap(({ level, en, nb }, index) =>
    seniority.map(
      (step): CategoryInput => [
        kioskLevel(level, step.years),
        `${en}, ${step.en}`,
        `${nb}, ${step.nb}`,
        Math.round((hourly[index] + step.add) * 100) / 100,
      ],
    ),
  );
}

/**
 * "Bevegelige helligdager" are the public holidays that can fall on a weekday, Christmas and New Year's
 * Day included, as Virke's own guidance pays them. With Easter Eve, 1 May and 17 May that is every
 * public holiday.
 */
const wholeDays = calendars.flatMap((c) => [...c.holidays, c.easterEve]);
const eves = calendars.flatMap((c) => [c.christmasEve, c.newYearEve, c.whitEve]);

/**
 * Night pay and the Sunday and holiday pay apply to all work, overtime included. The rules share one
 * stacking group, so an hour that qualifies for two of them pays the higher rate. The appendix does not
 * say whether they add up, so the catalogue pays only what every reading owes.
 */
const allWork: SupplementRule[] = [
  { days: allDays, from: "00:00", to: "06:00", rate: 110 },
  { days: [7], from: "00:00", to: "24:00", rate: 115 },
  { days: allDays, dates: wholeDays, from: "00:00", to: "24:00", rate: 115 },
  { days: allDays, dates: eves, from: "13:15", to: "24:00", rate: 115 },
];
/** Section 5 pays the evening rate only for ordinary hours Monday to Saturday. */
const ordinaryEvening: SupplementRule = { days: [1, 2, 3, 4, 5, 6], from: "21:00", to: "24:00", rate: 45 };

export const kioskRules: SupplementRule[] = [ordinaryEvening, ...allWork];

const noteEn = (week: string, extra: string) =>
  `Kiosk appendix to the HK–Virke retail agreement, ${week}-hour week. ${extra}Rates include the seniority supplement. ` +
  "There is no evening pay before 21:00 and no Saturday afternoon pay. Ordinary hours from 21:00 to 24:00 Monday to Saturday pay 45 kr, all work from 00:00 to 06:00 pays 110 kr, " +
  "and all work on Sundays, public holidays and Easter Eve, and after 13:15 on Christmas Eve, New Year's Eve and Whit Eve pays 115 kr. " +
  "The agreement doesn't say whether two of these add up in the same hour, so Tidex pays the higher one. If your payslip pays both, add your own supplement for only those hours, such as 110 kr on Sundays from 00:00 to 06:00, and choose to add it on top of other supplements. " +
  `Overtime starts after 9 hours in a day or ${week} hours in a week. Overtime from 13:00 on Saturdays and on the days before a public holiday is 100%, but not on 30 April or 16 May.`;
const noteNb = (week: string, extra: string) =>
  `Kioskbilaget til Landsoverenskomsten HK–Virke, ${week} timers uke. ${extra}Satsene inkluderer ansiennitetstillegget. ` +
  "Det er ikke kveldstillegg før kl. 21 og ikke lørdagstillegg på ettermiddagen. Ordinær arbeidstid kl. 21–24 mandag til lørdag gir 45 kr, alt arbeid kl. 00–06 gir 110 kr, " +
  "og alt arbeid på søndager, helligdager, påskeaften, 1. og 17. mai, og etter kl. 13.15 på jul-, nyttårs- og pinseaften gir 115 kr. " +
  "Avtalen sier ikke om to av disse legges sammen i samme time, så Tidex betaler det høyeste. Hvis lønnsslippen din betaler begge, legg til et eget tillegg bare for de timene, for eksempel 110 kr på søndager kl. 00–06, og velg å legge det oppå andre tillegg. " +
  `Overtid begynner etter 9 timer på en dag eller ${week} timer i uken. Overtid fra kl. 13 på lørdager og dagen før en helligdag gir 100 %, men ikke 30. april og 16. mai.`;

function kioskOvertime(week: number) {
  const overtime = standardOvertime(week, "08:00");
  return { ...overtime, rules: [...overtime.rules, ...hkAfternoonOvertime()] };
}

export const kioskTariffs: CatalogueEntry[] = [
  { id: "hk_kiosk", week: 37.5 },
  { id: "hk_kiosk_355", week: 35.5 },
].map(({ id, week }) => {
  const weekEn = String(week);
  const weekNb = weekEn.replace(".", ",");
  return tariff({
    id,
    en: `Kiosk, HK–Virke, ${weekEn} h`,
    nb: `Kiosk, HK–Virke, ${weekNb} t`,
    legalDate: "2026-04-01",
    activationDate: "2026-04-01",
    verifiedOn: VERIFIED_ON,
    source: agreement,
    sources: [overview],
    categories: categories(hourlyRates(week)),
    rules: kioskRules,
    // The Landsoverenskomst has had the 9-hour rule since at least 2016-2018 (section 3.1).
    // The appendix leaves section 3.3 of the retail agreement in place.
    overtime: { ...kioskOvertime(week), dailyThresholdHours: 9, dailyThresholdFrom: "2016-04-01", retainedSupplements: allWork },
    noteEn: noteEn(
      weekEn,
      week === 35.5 ? "It applies where you must work at least every third Sunday, or two shifts or a rota that regularly includes Sundays and holidays. " : "",
    ),
    noteNb: noteNb(
      weekNb,
      week === 35.5 ? "Den gjelder når du må jobbe minst hver tredje søndag, eller to skift eller turnus som jevnlig går på søn- og helligdager. " : "",
    ),
  });
});
