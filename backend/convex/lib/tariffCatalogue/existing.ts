import type { OvertimeConfig, SupplementRule } from "../shared/payroll/types";
import {
  allDays,
  calendars,
  CHECKED_ON,
  dateOffset,
  daysBeforeHolidays,
  datedPercent,
  holidayDates,
  holidayRules,
  minimumSource,
  overtimeRule,
  pastMidnightNoteEn,
  pastMidnightNoteNb,
  scopeEn,
  scopeNb,
  standardOvertime,
  tariff,
  weekdays,
  type CategoryInput,
  type CatalogueEntry,
} from "./model";

const hkSource =
  "https://www.virke.no/tariff-og-lonn/finn-tariffavtale/landsoverenskomsten-hk/";
/** Ordinary time ends at 13:15 on these days (section 2.17), so all later work is 100% overtime. */
const hkEves = calendars.flatMap((c) => [c.christmasEve, c.newYearEve, c.whitEve]);
/**
 * The red days Virke's guidance gives the Sunday rate: 25 and 26 December, 1 January, the Easter
 * holidays, and 1 and 17 May. No source says so for Ascension Day and Whit Monday.
 */
const hkRedDays = calendars.flatMap((c) =>
  c.holidays.filter(
    (date) =>
      /-05-(01|17)$/.test(date) ||
      (date !== dateOffset(c.easter, 39) && date !== dateOffset(c.easter, 50)),
  ),
);
/**
 * Section 3.3 pays 100% after ordinary time ends on a day before a Sunday or helligdag, and after
 * 13:00 when that day is a day off. Tidex doesn't know which it is, and both pay 100% from 13:00.
 */
export function hkAfternoonOvertime() {
  return [overtimeRule([6], "13:00", "24:00", 100), { ...overtimeRule(allDays, "13:00", "24:00", 100), dates: daysBeforeHolidays }];
}
const hkRules: SupplementRule[] = [
  { days: weekdays, from: "18:00", to: "21:00", rate: 22 },
  { days: weekdays, from: "21:00", to: "24:00", rate: 45 },
  { days: [6], from: "13:00", to: "15:00", rate: 45 },
  { days: [6], from: "15:00", to: "18:00", rate: 55 },
  { days: [6], from: "18:00", to: "24:00", rate: 110 },
  { days: [7], from: "00:00", to: "24:00", rate: 115 },
  { days: allDays, dates: hkRedDays, from: "00:00", to: "24:00", rate: 115 },
  // One group with the rules above, so the 100% replaces evening, Saturday and Sunday pay.
  datedPercent(hkEves, "13:15", "24:00", 100),
];
const hkOvertime = standardOvertime(37.5, "08:00");
hkOvertime.rules.push({ ...overtimeRule(allDays, "13:15", "24:00", 100), dates: hkEves }, ...hkAfternoonOvertime());
export const existingTariffs: CatalogueEntry[] = [
  tariff({
    id: "hk_retail",
    en: "Retail, HK–Virke (Coop, Kiwi, Bunnpris and others)",
    nb: "Butikk, HK–Virke (Coop, Kiwi, Bunnpris m.fl.)",
    legalDate: "2026-04-01",
    source: hkSource,
    sources: [
      "https://www.virke.no/globalassets/6.tariff-og-lonn/protokoller-og-lonnssatser/landsoverenskomsten-hk/landsoverenskomsten-2026-2028-virke-hk2.pdf",
      "https://www.virke.no/arbeidsgiverstotte/arbeidstid-overtid/helligdager/",
    ],
    categories: [
      [-1, "Under 16", "Under 16 år", 136.41],
      [-2, "16–17 years", "16–17 år", 139.4],
      ...[195.04, 195.88, 197.96, 203.55, 221.31, 271.64].map(
        (rate, i): CategoryInput => [
          i + 1,
          `Level ${i + 1}`,
          `Trinn ${i + 1}`,
          rate,
        ],
      ),
    ],
    rules: hkRules,
    // The Landsoverenskomst has had the 9-hour rule since at least 2016-2018 (section 3.1).
    overtime: { ...hkOvertime, dailyThresholdHours: 9, dailyThresholdFrom: "2016-04-01" },
    noteEn:
      "Standard retail table. Earlier 2026 increases were handled separately as backpay. Local pay and apprentices require your contract. Overtime starts after 9 hours in a day or 37.5 hours in a week. With a written averaging agreement a day can be 10 hours, so change the daily limit. Overtime from 13:00 on Saturdays and on the days before a public holiday is 100%, but not on 30 April or 16 May. If your ordinary hours end earlier on such a day, overtime is 100% from then, so change the overtime rates. Work after 13:15 on Christmas Eve, New Year's Eve and Whit Saturday is paid as 100% overtime, without evening or weekend pay. Christmas Day, Boxing Day, New Year's Day, the Easter holidays, 1 May and 17 May pay the Sunday rate. Tidex adds nothing on Ascension Day or Whit Monday, because no source settles it. If your payslip has Sunday pay on those days, add it as a local supplement. " +
      pastMidnightNoteEn,
    noteNb:
      "Vanlig butikktabell. Tidligere tillegg i 2026 ble håndtert som etterbetaling. Lokal lønn og lærlinger krever arbeidsavtalen din. Overtid begynner etter 9 timer på en dag eller 37,5 timer i uken. Med skriftlig avtale om gjennomsnittsberegning kan en dag være 10 timer, så endre dagsgrensen. Overtid fra kl. 13 på lørdager og dagen før en helligdag gir 100 %, men ikke 30. april og 16. mai. Slutter den ordinære arbeidstiden din tidligere en slik dag, gir overtid 100 % fra da, så endre overtidssatsene. Arbeid etter kl. 13.15 julaften, nyttårsaften og pinseaften betales som overtid med 100 %, uten kvelds- eller helgetillegg. 1. og 2. juledag, 1. nyttårsdag, helligdagene i påsken, 1. mai og 17. mai gir søndagstillegg. Tidex legger ikke til noe på Kristi himmelfartsdag eller 2. pinsedag, fordi ingen kilde avklarer det. Har du søndagstillegg på lønnsslippen de dagene, legger du det til som et lokalt tillegg. " +
      pastMidnightNoteNb,
  }),
  tariff({
    id: "bygg_allmenngjort",
    en: "Construction, statutory minimum",
    nb: "Bygg, allmenngjort",
    legalDate: "2026-11-06",
    source: minimumSource,
    categories: [
      [-1, "Under 18", "Under 18 år", 169.91],
      [1, "Unskilled, no experience", "Ufaglært uten bransjeerfaring", 250.63],
      [2, "Unskilled, at least 1 year", "Ufaglært, minst 1 års erfaring", 260.45],
      [3, "Qualified worker", "Fagarbeider", 276.48],
    ],
    noteEn: `${scopeEn} Weekly overtime threshold only.`,
    noteNb: `${scopeNb} Overtid beregnes bare etter uketerskelen.`,
  }),
  tariff({
    id: "renhold_allmenngjort",
    en: "Cleaning, statutory minimum",
    nb: "Renhold, allmenngjort",
    legalDate: "2026-11-06",
    source: minimumSource,
    categories: [
      [-1, "Under 18", "Under 18 år", 196.05],
      [1, "Adult", "Voksen", 247.29],
    ],
    rules: [{ days: allDays, from: "21:00", to: "06:00", rate: 29 }],
    noteEn: `${scopeEn} Not the collective agreement. Weekly overtime threshold only.`,
    noteNb: `${scopeNb} Ikke full tariffavtale. Overtid beregnes bare etter uketerskelen.`,
  }),
];

const riksRatesSource =
  "https://www.fellesforbundet.no/wp-content/uploads/2015/12/Riksavtalens-satser-fra-1.-juni-2026.pdf";
const riksRulesSource =
  "https://www.nhoreiseliv.no/contentassets/3b3a903b8ed84576a60df30606b3fe5b/riksavtalen-2024---2026.pdf";
const seniorities = [0, 2, 4, 6, 8, 10];
const riksBands = [
  {
    en: "Other staff, no certificate",
    nb: "Øvrige, uten fagbrev",
    levels: [1, 7, 2, 8, 9, 3],
    normal: [215.29, 218.9, 232.51, 236.59, 239.21, 241.61],
    reduced: [227.17, 230.98, 245.34, 249.65, 252.41, 254.95],
  },
  {
    en: "Other staff, qualified",
    nb: "Øvrige, med fagbrev",
    levels: [4, 10, 5, 11, 12, 6],
    normal: [230.29, 233.9, 247.51, 251.59, 254.21, 256.61],
    reduced: [243, 246.81, 261.17, 265.48, 268.24, 270.77],
  },
  {
    en: "Cook, no certificate",
    nb: "Kokk, uten fagbrev",
    levels: [101, 102, 103, 104, 105, 106],
    normal: [220.21, 221.83, 235.44, 236.59, 239.21, 241.61],
    reduced: [232.36, 234.07, 248.44, 249.65, 252.41, 254.95],
  },
  {
    en: "Cook, qualified",
    nb: "Kokk, med fagbrev",
    levels: [111, 112, 113, 114, 115, 116],
    normal: [235.21, 236.83, 250.44, 251.59, 254.21, 256.61],
    reduced: [248.19, 249.9, 264.26, 265.48, 268.24, 270.77],
  },
];
const riksCategories = (reduced: boolean): CategoryInput[] => [
  [-3, "Under 17", "Under 17 år", reduced ? 161.53 : 153.08],
  [-1, "17 years", "17 år", reduced ? 171.55 : 162.58],
  [-2, "18 years", "18 år", reduced ? 186.6 : 176.84],
  ...riksBands.flatMap((band) =>
    seniorities.map(
      (years, i): CategoryInput => [
        band.levels[i],
        `${band.en}, ${years === 0 ? (band.en.includes("no certificate") ? "20+, or 4 months of practice after 18" : "entry") : `${years} years`}`,
        `${band.nb}, ${years === 0 ? (band.nb.includes("uten fagbrev") ? "over 20 år eller 4 måneders praksis etter 18 år" : "begynner") : `${years} år`}`,
        (reduced ? band.reduced : band.normal)[i],
      ],
    ),
  ),
];
/**
 * Section 4.1 point 1.2: 50%, and 100% between 21:00 and 06:00. The section names no Sunday or
 * holiday rate, so the clock decides on every day. Point 1.3 pays 100% on a worker's ordinary days
 * off, which Tidex doesn't know. Holiday pay is a supplement and stays during overtime.
 */
function riksOvertime(week: number): OvertimeConfig {
  const byClock = (appliesOnHolidays: boolean) =>
    (
      [
        ["00:00", "06:00", 100],
        ["06:00", "21:00", 50],
        ["21:00", "24:00", 100],
      ] as const
    ).map(([from, to, percent]) => ({ ...overtimeRule(allDays, from, to, percent), appliesOnHolidays }));
  // A rule for all seven days that applies on holidays counts on holidays only.
  return { enabled: true, weeklyThresholdHours: week, retainSupplements: true, rules: [...byClock(false), ...byClock(true)] };
}
for (const week of [37.5, 35.5])
  for (const role of ["other", "guard", "manual"]) {
    const reduced = week === 35.5;
    const roleEn =
      role === "other"
        ? "ordinary night work"
        : role === "guard"
          ? "night guard"
          : "night guard with agreed manual work";
    const roleNb =
      role === "other"
        ? "ordinært nattarbeid"
        : role === "guard"
          ? "nattevakt"
          : "nattevakt med avtalt manuelt arbeid";
    const excluded = calendars.flatMap((c) => [
      ...c.holidays,
      c.easterEve,
      c.whitEve,
      c.christmasEve,
      c.newYearEve,
    ]);
    const rules: SupplementRule[] = [
      {
        days: weekdays,
        from: "21:00",
        to: "24:00",
        rate: 16.59,
        excludedShiftStartDates: excluded,
      },
      {
        days: [6],
        from: "14:00",
        to: "24:00",
        rate: 31.52,
        excludedShiftStartDates: excluded,
      },
      {
        days: [7],
        from: "06:00",
        to: "24:00",
        rate: 31.52,
        excludedShiftStartDates: excluded,
      },
      {
        days: allDays,
        from: "00:00",
        to: "06:00",
        rate: role === "other" ? 58.04 : 43.94,
        excludedShiftStartDates: excluded,
      },
    ];
    if (role === "manual")
      rules.push({
        days: allDays,
        from: "00:00",
        to: "06:00",
        rate: 24.87,
        stackingGroup: "manual",
      });
    for (const rule of rules)
      if (rule.stackingGroup !== "manual")
        rule.excludedShiftStartDates = excluded;
    rules.push({
      days: allDays,
      from: "00:00",
      to: "24:00",
      percent: 100,
      shiftStartDates: holidayDates,
    });
    const eves = calendars.flatMap((c) => [
      c.easterEve,
      c.whitEve,
      c.christmasEve,
      c.newYearEve,
    ]);
    rules.push({
      days: allDays,
      from: "15:00",
      to: "24:00",
      percent: 100,
      dates: eves,
      shiftStartDates: eves,
    });
    rules.push({
      days: allDays,
      from: "00:00",
      to: "24:00",
      percent: 100,
      dates: eves.map((d) => dateOffset(d, 1)),
      shiftStartDates: eves,
    });
    if (role !== "other") {
      const followingNights = [
        ...new Set(
          [...holidayDates, ...eves].map((date) => dateOffset(date, 1)),
        ),
      ];
      rules.push({
        days: allDays,
        from: "00:00",
        to: "24:00",
        percent: 100,
        shiftStartDates: followingNights,
        shiftStartBefore: "06:00",
      });
    }
    existingTariffs.push(
      tariff({
        id:
          role === "other" && !reduced
            ? "riksavtalen_hotel"
            : `riksavtalen_${role}_${reduced ? 355 : 375}`,
        en: `Hotel and restaurant, ${week} h, ${roleEn}`,
        nb: `Hotell og restaurant, ${String(week).replace(".", ",")} t, ${roleNb}`,
        legalDate: "2026-06-01",
        source: riksRatesSource,
        sources: [riksRulesSource],
        categories: riksCategories(reduced),
        rules,
        overtime: riksOvertime(week),
        noteEn:
          "Fixed hourly pay and ordinary UB. Holiday pay follows the shift's start day. Work-plan overtime, percentage-paid servers and local allowances are not included. Weekly overtime threshold only. Overtime is 50%, and 100% from 21:00 to 06:00, on every day. On your ordinary days off every hour pays 100%, and a public holiday on a day off pays both holiday pay and 100% overtime. Tidex doesn't know your days off, so change the overtime rates if you work them. Part-timers get overtime past a full daily shift, at least 7 hours 5 minutes, or past 35.5 hours in a week. Tidex uses only your schedule's weekly limit, so change the overtime limits if you work part-time.",
        noteNb:
          "Fast timelønn og ordinære tillegg. Helligdagsbetaling følger vaktens startdag. Overtid etter arbeidsplan, prosentlønnede servitører og lokale tillegg er ikke inkludert. Overtid beregnes bare etter uketerskelen. Overtid gir 50 %, og 100 % kl. 21–06, alle dager. På ordinære fridager gir hver time 100 %, og en helligdag på en fridag gir både helligdagstillegg og 100 % overtid. Tidex kjenner ikke fridagene dine, så endre overtidssatsene hvis du jobber på dem. Deltidsansatte får overtid ut over full daglig vakt, minst 7 timer og 5 minutter, eller ut over 35,5 timer i uken. Tidex bruker bare ukegrensen for arbeidstidsordningen din, så endre overtidsgrensene hvis du jobber deltid.",
      }),
    );
  }

const securitySource =
  "https://www.nhosh.no/contentassets/385855c87911442eaf6c8fccaf866049/tariffbrev-2026-vekter.pdf";
const securityText =
  "https://www.virke.no/globalassets/uploaded-files/finn-tariffavtale/vekteroverenskomsten-2024-2026-nho-service-og-handel-naf.pdf";
const securityBands = [
  "0–12 months",
  "1–3 years",
  "3–5 years",
  "5–7 years",
  "7–9 years",
  "9+ years",
];
const securityBandsNb = [
  "0–12 måneder",
  "1–3 år",
  "3–5 år",
  "5–7 år",
  "7–9 år",
  "Minst 9 år",
];
for (const [week, rates] of [
  [37.5, [246.22, 248.72, 250.92, 251.92, 253.72, 255.72]],
  [35.5, [260.08, 262.72, 265.05, 266.1, 268, 270.12]],
  [33.6, [274.81, 277.6, 280.05, 281.17, 283.18, 285.41]],
] satisfies [number, number[]][]) {
  const holidayPremiums: SupplementRule[] = [];
  for (const c of calendars) {
    for (const [start, end, from] of [
      [dateOffset(c.easter, -4), dateOffset(c.easter, 2), "18:00"],
      [`${c.year}-04-30`, `${c.year}-05-02`, "21:00"],
      [`${c.year}-05-16`, `${c.year}-05-18`, "21:00"],
      [dateOffset(c.easter, 38), dateOffset(c.easter, 40), "18:00"],
      [c.whitEve, dateOffset(c.easter, 51), "15:00"],
      [c.christmasEve, `${c.year}-12-27`, "15:00"],
      [c.newYearEve, `${c.year + 1}-01-02`, "15:00"],
    ] satisfies [string, string, `${number}:${number}`][]) {
      holidayPremiums.push(
        datedPercent([start], from, "24:00", 100, {
          percentageBaseRate: 40008.29 / 162.5,
        }),
      );
      for (let d = dateOffset(start, 1); d < end; d = dateOffset(d, 1))
        holidayPremiums.push(
          datedPercent([d], "00:00", "24:00", 100, {
            percentageBaseRate: 40008.29 / 162.5,
          }),
        );
      holidayPremiums.push(
        datedPercent([end], "00:00", "06:00", 100, {
          percentageBaseRate: 40008.29 / 162.5,
        }),
      );
    }
  }
  const categories: CategoryInput[] = rates.map((rate, i) => [
    i + 1,
    securityBands[i],
    securityBandsNb[i],
    rate,
  ]);
  categories.push(
    ...rates.map(
      (rate, i): CategoryInput => [
        i + 11,
        `${securityBands[i]}, qualified`,
        `${securityBandsNb[i]}, med fagbrev`,
        Number((rate + 14.5).toFixed(2)),
      ],
    ),
  );
  const overtime = standardOvertime(week, "06:00", "12:00", true);
  // Security's ordinary night overtime is 50%, unlike hospitality.
  overtime.rules = overtime.rules.filter(
    (r) => !(r.days.length === 6 && r.percent === 100),
  );
  overtime.rules.push(
    {
      days: [1, 2, 3, 4, 5, 6],
      from: "00:00",
      to: "24:00",
      percent: 50,
      appliesOnHolidays: false,
    },
    {
      days: [1],
      from: "00:00",
      to: "06:00",
      percent: 100,
      appliesOnHolidays: false,
    },
  );
  for (const rule of holidayPremiums)
    overtime.rules.push({
      days: allDays,
      from: rule.from,
      to: rule.to,
      percent: 100,
      appliesOnHolidays: true,
      dates: rule.dates,
    });
  const adult = tariff({
    id:
      week === 37.5
        ? "vekteroverenskomst"
        : `vekter_${String(week).replace(".", "")}`,
    en: `Security, ${week} h`,
    nb: `Vekter, ${String(week).replace(".", ",")} t`,
    legalDate: "2026-04-01",
    source: securitySource,
    sources: [securityText],
    categories,
    rules: [
      {
        days: allDays,
        from: "21:00",
        to: "06:00",
        rate: 28,
        stackingGroup: "night",
      },
      {
        days: [6],
        from: "18:00",
        to: "24:00",
        rate: 48,
        stackingGroup: "weekend",
      },
      {
        days: [7],
        from: "00:00",
        to: "24:00",
        rate: 48,
        stackingGroup: "weekend",
      },
      {
        days: [1],
        from: "00:00",
        to: "06:00",
        rate: 48,
        stackingGroup: "weekend",
      },
      ...holidayPremiums.map((r) => ({ ...r, stackingGroup: "holiday" })),
    ],
    overtime,
    noteEn:
      "Choose the schedule in your contract. Qualified categories include 14.50 fagbrev pay. Apprentices use the published 37.5-hour amounts. Work-plan overtime, same-shift call-outs, service allowances and continuous shift arrangements require manual adjustment. Part-timers are paid by the 37.5-hour rates for day work and the 35.5-hour rates for night and weekend work, but Tidex uses the schedule you choose for every hour. A shift under 3 hours is paid as 3 hours, which Tidex does not add.",
    noteNb:
      "Velg arbeidstidsordningen i avtalen din. Fagbrev er inkludert med 14,50 i fagarbeidersatsene. Lærlinger bruker publiserte satser for 37,5 timer. Overtid etter arbeidsplan, tilkalling samme vakt, tjenestetillegg og kontinuerlig skift må tilpasses manuelt. Deltidsansatte lønnes etter 37,5 timer for dagtid og 35,5 timer for natt- og helgearbeid, men Tidex bruker ordningen du velger for alle timer. En vakt under 3 timer betales som 3 timer, noe Tidex ikke legger til.",
  });
  existingTariffs.push(adult);
  if (week === 37.5) {
    const apprenticeRules = adult.version.supplements.rules.map((rule) => ({
      ...rule,
      ...(rule.rate === undefined ? {} : { rate: rule.rate / 2 }),
      ...(rule.percent === undefined ? {} : { percent: rule.percent / 2 }),
    }));
    existingTariffs.push(
      tariff({
        id: "vekter_apprentice_375",
        en: "Security, apprentices, 37.5 h",
        nb: "Vekter, lærlinger, 37,5 t",
        legalDate: adult.version.legal_effective_date,
        source: securitySource,
        sources: [securityText],
        categories: [
          [21, "Apprentice, first year", "Lærling, første år", 104.29],
          [22, "Apprentice, second year", "Lærling, andre år", 156.43],
        ],
        rules: apprenticeRules,
        overtime: {
          ...overtime,
          baseRate: rates[0],
          retainedSupplements: adult.version.supplements.rules,
        },
        noteEn:
          "Apprentice work within the training plan, with half supplement rates. Work outside that plan uses the adult entry table. Weekly overtime uses the adult entry wage and full supplements; other work-plan changes require manual adjustment.",
        noteNb:
          "Lærlingearbeid innenfor opplæringsplanen, med halve tilleggssatser. Arbeid utenfor planen bruker begynnerlønn for voksne. Ukentlig overtid bruker voksen begynnerlønn og fulle tillegg. Andre arbeidsplanendringer må tilpasses manuelt.",
      }),
    );
  }
}
