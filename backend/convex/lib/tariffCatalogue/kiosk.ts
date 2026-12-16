import type { SupplementRule } from "../shared/payroll/types";
import {
  allDays,
  calendars,
  dateOffset,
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

/** Section 14.1 minimum monthly pay from 1 April 2026, as hourly rates. */
const levels = [
  { level: -1, en: "Under 16", nb: "Under 16 år" },
  { level: -2, en: "16–17 years", nb: "16–17 år" },
  ...[1, 2, 3, 4, 5, 6].map((level) => ({ level, en: `Level ${level}`, nb: `Trinn ${level}` })),
];
/** Monthly pay divided by 162.5 hours, the table Virke publishes for the 37.5-hour week. */
const hourly375 = [136.41, 139.4, 195.04, 195.88, 197.96, 203.55, 221.31, 271.64];
/** Monthly pay divided by 154 hours, the divisor the agreement's bingo table uses for 35.5-hour shift work (page 74). */
const hourly355 = [143.94, 147.1, 205.81, 206.69, 208.89, 214.79, 233.53, 286.64];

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

/** Section 3 pays 115 kr for Sundays and holidays, and section 5 the night rate. The two add up. */
const SUNDAY_HOLIDAY = "kiosk_sunday_holiday";

const movableHolidays = calendars.flatMap((c) => [-3, -2, 1, 39, 50].map((days) => dateOffset(c.easter, days)));
const wholeDays = [
  ...movableHolidays,
  ...calendars.flatMap((c) => [c.easterEve, `${c.year}-05-01`, `${c.year}-05-17`]),
];
const eves = calendars.flatMap((c) => [c.christmasEve, c.newYearEve, c.whitEve]);

/** Night pay and the Sunday and holiday pay apply to all work, overtime included. */
const allWork: SupplementRule[] = [
  { days: allDays, from: "00:00", to: "06:00", rate: 110 },
  { days: [7], from: "00:00", to: "24:00", rate: 115, stackingGroup: SUNDAY_HOLIDAY },
  { days: allDays, dates: wholeDays, from: "00:00", to: "24:00", rate: 115, stackingGroup: SUNDAY_HOLIDAY },
  { days: allDays, dates: eves, from: "13:15", to: "24:00", rate: 115, stackingGroup: SUNDAY_HOLIDAY },
];
/** Section 5 pays the evening rate only for ordinary hours Monday to Saturday. */
const ordinaryEvening: SupplementRule = { days: [1, 2, 3, 4, 5, 6], from: "21:00", to: "24:00", rate: 45 };

export const kioskRules: SupplementRule[] = [ordinaryEvening, ...allWork];

const noteEn = (week: string, extra: string) =>
  `Kiosk appendix to the HK–Virke retail agreement, ${week}-hour week. ${extra}Rates include the seniority supplement. ` +
  "There is no evening pay before 21:00 and no Saturday afternoon pay. Ordinary hours from 21:00 to 24:00 Monday to Saturday pay 45 kr, all work from 00:00 to 06:00 pays 110 kr, " +
  "and all work on Sundays, movable holidays, Easter Eve, 1 May and 17 May, and after 13:15 on Christmas Eve, New Year's Eve and Whit Eve pays 115 kr. Night pay and the 115 kr add up. " +
  "The appendix doesn't list Christmas Day, Boxing Day or New Year's Day, so they pay 115 kr only on a Sunday. " +
  "Part-time staff are paid overtime only beyond 37.5 hours that week or 9 hours that day. Weekly overtime threshold only.";
const noteNb = (week: string, extra: string) =>
  `Kioskbilaget til Landsoverenskomsten HK–Virke, ${week} timers uke. ${extra}Satsene inkluderer ansiennitetstillegget. ` +
  "Det er ikke kveldstillegg før kl. 21 og ikke lørdagstillegg på ettermiddagen. Ordinær arbeidstid kl. 21–24 mandag til lørdag gir 45 kr, alt arbeid kl. 00–06 gir 110 kr, " +
  "og alt arbeid på søndager, bevegelige helligdager, påskeaften, 1. og 17. mai, og etter kl. 13.15 på jul-, nyttårs- og pinseaften gir 115 kr. Nattillegget og 115 kr legges sammen. " +
  "Bilaget nevner ikke første og andre juledag eller nyttårsdag, så de gir 115 kr bare på en søndag. " +
  "Deltidsansatte får overtid bare utover 37,5 timer den uken eller 9 timer den dagen. Overtid beregnes bare etter uketerskelen.";

export const kioskTariffs: CatalogueEntry[] = [
  { id: "hk_kiosk", week: 37.5, hourly: hourly375 },
  { id: "hk_kiosk_355", week: 35.5, hourly: hourly355 },
].map(({ id, week, hourly }) => {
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
    categories: categories(hourly),
    rules: kioskRules,
    overtime: { ...standardOvertime(week, "08:00"), retainedSupplements: allWork },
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
