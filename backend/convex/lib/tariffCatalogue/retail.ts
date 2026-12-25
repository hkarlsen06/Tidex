import type { SupplementRule } from "../shared/payroll/types";
import {
  allDays,
  calendars,
  datedPercent,
  daysBeforeHolidays,
  flatFagbrevEn,
  flatFagbrevNb,
  holidayRules,
  mayEvesNoteEn,
  mayEvesNoteNb,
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

const retailNoteEn = `${scopeEn} Weekly overtime only. Scheduled daily overtime and minimum call-out payments need manual adjustment.`;
const retailNoteNb = `${scopeNb} Bare ukentlig overtid. Overtid etter daglig arbeidsplan og minstebetaling ved tilkalling må tilpasses manuelt.`;
/** For agreements that make every hour past 9 in a day overtime, whatever the schedule. */
const dailyNoteEn = (week: number) =>
  `${scopeEn} Overtime starts after 9 hours in a day or ${week} hours in a week. Overtime after your scheduled day and minimum call-out payments need manual adjustment.`;
const dailyNoteNb = (week: number) =>
  `${scopeNb} Overtid begynner etter 9 timer på en dag eller ${String(week).replace(".", ",")} timer i uken. Overtid etter den planlagte arbeidsdagen og minstebetaling ved tilkalling må tilpasses manuelt.`;
const handelRules: SupplementRule[] = [
  { days: weekdays, from: "18:00", to: "21:00", rate: 22 },
  { days: weekdays, from: "21:00", to: "24:00", rate: 45 },
  { days: [6], from: "13:00", to: "15:00", rate: 55 },
  { days: [6], from: "15:00", to: "18:00", rate: 65 },
  { days: [6], from: "18:00", to: "24:00", rate: 120 },
  { days: [7], from: "00:00", to: "24:00", rate: 120 },
  datedPercent(
    calendars.flatMap((c) => [c.christmasEve, c.newYearEve, c.whitEve]),
    "13:15",
    "24:00",
    100,
    { stackingGroup: "holiday" },
  ),
  datedPercent(
    calendars.map((c) => c.easterEve),
    "00:00",
    "24:00",
    100,
    { stackingGroup: "holiday" },
  ),
];
const butikkEves = calendars.flatMap((c) => [c.christmasEve, c.newYearEve]);
const butikkOvertime = standardOvertime(37.5, "08:00", "12:00");
butikkOvertime.rules.push({
  ...overtimeRule(allDays, "13:00", "24:00", 100),
  dates: butikkEves,
});
/** Butikk NHO wages by years of service, 0 to 6. */
const butikkNhoRates = [198.68, 201.39, 203.41, 209.28, 211.3, 221.6, 257.02];

export const retailTariffs: CatalogueEntry[] = [
  tariff({
    id: "handel_nho",
    en: "Retail, NHO Handelsoverenskomsten",
    nb: "Handel, NHO Handelsoverenskomsten",
    legalDate: "2026-04-01",
    source: "https://hk.no/shared-files/6846/",
    sources: [
      "https://www.nhosh.no/contentassets/abb252e3ee844c1b8d259089b5dcc038/tariffbrev-hok-2026.pdf",
    ],
    categories: [
      [-1, "16 or younger", "16 år eller yngre", 148.66],
      [-2, "17 years", "17 år", 151.66],
      ...[195.8, 196.6, 198.7, 203.3, 221.1, 276.29].map(
        (r, i): CategoryInput => [i + 1, `Level ${i + 1}`, `Trinn ${i + 1}`, r],
      ),
      [7, "Qualified, entry", "Fagbrev, begynner", 276.29],
      [
        8,
        "Qualified, year 2 / practice candidate",
        "Fagbrev, fra år 2 / praksiskandidat",
        288.79,
      ],
    ],
    rules: handelRules,
    overtime: {
      ...standardOvertime(37.5, "08:00", "13:00"),
      // Checked only in the 2026-2028 text.
      dailyThresholdHours: 9,
      dailyThresholdFrom: "2026-04-01",
      retainedSupplements: handelRules.filter(
        (rule) => rule.dates !== undefined,
      ),
    },
    noteEn: `${dailyNoteEn(37.5)} ${mayEvesNoteEn("13:00")} ${pastMidnightNoteEn}`,
    noteNb: `${dailyNoteNb(37.5)} ${mayEvesNoteNb("13")} ${pastMidnightNoteNb}`,
  }),
  tariff({
    id: "butikk_nho",
    en: "Retail, NHO Butikkoverenskomsten",
    nb: "Butikk, NHO Butikkoverenskomsten",
    legalDate: "2026-05-01",
    source:
      "https://www.nhosh.no/contentassets/6aa225fee04043d9b9a6bc9e0a1986a3/protokoll-butikkoverenskomsten-2026-07-09.pdf",
    sources: ["https://hk.no/shared-files/7703/"],
    categories: [
      [-1, "16 years", "16 år", 153.98],
      [-2, "17 years", "17 år", 157.74],
      ...butikkNhoRates.map(
        (r, i): CategoryInput => [
          i + 1,
          `${i} years of service`,
          `${i} års ansiennitet`,
          r,
        ],
      ),
      ...butikkNhoRates.map(
        (r, i): CategoryInput => [
          i + 11,
          `${i} years, relevant certificate`,
          `${i} år, relevant fagbrev`,
          Number((r + 11).toFixed(2)),
        ],
      ),
    ],
    rules: [
      { days: weekdays, from: "18:00", to: "21:00", rate: 21 },
      { days: weekdays, from: "21:00", to: "24:00", rate: 42 },
      { days: [6], from: "13:00", to: "16:00", rate: 42 },
      { days: [6], from: "16:00", to: "24:00", rate: 84 },
      datedPercent(butikkEves, "13:00", "24:00", 100),
    ],
    overtime: butikkOvertime,
    noteEn: `${retailNoteEn} UB excludes holiday substitutes. Work after 13:00 on Christmas Eve and New Year's Eve is paid as 100% overtime without UB. On other days before a public holiday, overtime after your ordinary working day is 100%, which Tidex does not apply. The night-overtime start condition and scheduled time off must be checked against your contract. ${pastMidnightNoteEn}`,
    noteNb: `${retailNoteNb} Ferievikarer har ikke UB. Arbeid etter kl. 13.00 julaften og nyttårsaften betales som overtid med 100 % uten UB. Andre dager før en helligdag er overtid etter den ordinære arbeidsdagen 100 %, noe Tidex ikke beregner. Vilkåret om når nattovertid begynner og oppsatte fridager må kontrolleres mot avtalen din. ${pastMidnightNoteNb}`,
  }),
];
retailTariffs[0].version.overtime.rules.push({
  days: allDays,
  from: "13:00",
  to: "24:00",
  percent: 100,
  appliesOnHolidays: true,
  // Section 3.11 names 1 and 17 May apart from the helligdager, so 30 April and 16 May are left out.
  dates: daysBeforeHolidays,
});

for (const week of [37.5, 35.5]) {
  const ratio = 37.5 / week;
  const rates = [196.08, 199.07, 202.08, 205.07, 211.07, 256.58];
  const years = [0, 2, 3, 4, 5, 6];
  const entry = tariff({
    id: week === 37.5 ? "energy_hk_virke" : "energy_hk_virke_355",
    en: `Energy stations, HK–Virke, ${week} h`,
    nb: `Energistasjon, HK–Virke, ${String(week).replace(".", ",")} t`,
    legalDate: "2026-04-01",
    source:
      "https://www.virke.no/tariff-og-lonn/finn-tariffavtale/energistasjonsoverenskomsten-virkehk/",
    sources: [
      "https://www.virke.no/globalassets/6.tariff-og-lonn/protokoller-og-lonnssatser/bensinstasjonoversenskomsten-virkehk/energistasjonsoverkomsten-2024-2026-virke-hk2.pdf",
      "https://www.virke.no/globalassets/6.tariff-og-lonn/protokoller-og-lonnssatser/energistasjonsoverenskomsten-hk/protokoll-05.10.26---hovedoppgjoret-2026---energistasjonsoverenskomsten-virke-hk.pdf",
    ],
    categories: [
      [-1, "Under 18", "Under 18 år", 149.84 * ratio],
      ...rates.map(
        (r, i): CategoryInput => [
          i + 1,
          `${years[i]} years`,
          `${years[i]} års ansiennitet`,
          r * ratio,
        ],
      ),
      ...rates.map(
        (r, i): CategoryInput => [
          i + 11,
          `${years[i]} years, qualified`,
          `${years[i]} år, med fagbrev`,
          // Section 2.7.1.1 converts only "Grunnlønn §19.2", so the 10 kr is added after the conversion.
          r * ratio + 10,
        ],
      ),
    ],
    rules: [
      { days: weekdays, from: "18:00", to: "21:00", rate: 12 },
      { days: weekdays, from: "21:00", to: "24:00", rate: 22 },
      { days: weekdays, from: "00:00", to: "06:00", rate: 32 },
      { days: [6], from: "18:00", to: "24:00", rate: 27.5 },
      { days: [7], from: "00:00", to: "06:00", rate: 38 },
      { days: [7], from: "06:00", to: "18:00", rate: 24.5 },
      { days: [7], from: "18:00", to: "24:00", rate: 27.5 },
      ...holidayRules(100, "15:00", false, "15:00"),
    ],
    overtime: {
      ...standardOvertime(week, "06:00", "24:00"),
      // Energistasjonsoverenskomsten 2024-2026 already has the rule.
      dailyThresholdHours: 9,
      dailyThresholdFrom: "2024-04-01",
      retainedSupplements: holidayRules(100, "15:00", false, "15:00"),
    },
    noteEn: `${dailyNoteEn(week)}${week === 37.5 ? "" : ` ${flatFagbrevEn(10)}`}`,
    noteNb: `${dailyNoteNb(week)}${week === 37.5 ? "" : ` ${flatFagbrevNb(10)}`}`,
  });
  retailTariffs.push(entry);
}
const grossistSource =
  "https://www.virke.no/tariff-og-lonn/finn-tariffavtale/grossistoverenskomsten-ff/";
for (const shifts of [1, 2, 3]) {
  const hours = shifts === 1 ? 37.5 : shifts === 2 ? 36.5 : 35.5;
  const ratio = 37.5 / hours;
  const overtime = standardOvertime(hours, "07:00", "14:00", shifts !== 1);
  if (shifts !== 1) overtime.enabled = false;
  // Section 7.1 point 3 adds 12 kr "på den til enhver tid gjeldende lønn". It is not converted for the shorter weeks.
  const fagbrev = 12;
  const fagbrevEn = `Qualified categories add ${fagbrev.toFixed(2)} for a relevant public fagbrev.${shifts === 1 ? "" : " Tidex adds it without converting it for the shorter week. If your payslip converts it, enter your own hourly wage."}`;
  const fagbrevNb = `Fagarbeidersatsene har ${fagbrev.toFixed(2).replace(".", ",")} i tillegg for relevant offentlig fagbrev.${shifts === 1 ? "" : " Tidex legger det til uten å omregne det for den kortere uken. Omregner lønnsslippen din det, legger du inn din egen timelønn."}`;
  retailTariffs.push(
    tariff({
      id: `grossist_virke_${shifts}`,
      en: `Warehouse, Virke, ${shifts === 1 ? "day work" : `${shifts} shifts`}`,
      nb: `Lager, Virke, ${shifts === 1 ? "dagarbeid" : `${shifts}-skift`}`,
      legalDate: "2026-04-01",
      source: grossistSource,
      sources: [
        "https://www.virke.no/globalassets/6.tariff-og-lonn/tariffavtaler/2020/grossistoverenskomsten-virke-fellesforbundet-2024-2026-korrig.-19.11.24.pdf",
        "https://www.virke.no/globalassets/6.tariff-og-lonn/protokoller-og-lonnssatser/grossistoverenskomsten-fellesforbundet/protokoll-19.06.26---hovedoppgjoret-2026---riksmeklerens-motebok-virke-fellesforbundet.pdf",
      ],
      categories: [
        [-1, "16–17 years", "16–17 år", 196.5 * ratio],
        [-2, "17–18 years", "17–18 år", 224.58 * ratio],
        [1, "Adult warehouse worker", "Voksen lagerarbeider", 280.72 * ratio],
        [
          2,
          "Working foreman or mechanic",
          "Arbeidende formann eller mekaniker",
          284.08 * ratio,
        ],
        [
          11,
          "Adult warehouse worker, qualified",
          "Voksen lagerarbeider, med fagbrev",
          280.72 * ratio + fagbrev,
        ],
        [
          12,
          "Working foreman or mechanic, qualified",
          "Arbeidende formann eller mekaniker, med fagbrev",
          284.08 * ratio + fagbrev,
        ],
      ],
      rules:
        shifts === 1
          ? [
              {
                days: [1, 2, 3, 4, 5, 6],
                from: "04:00",
                to: "06:00",
                percent: 100,
              },
              {
                days: [1, 2, 3, 4, 5, 6],
                from: "06:00",
                to: "07:00",
                percent: 60,
              },
              { days: [6], from: "07:00", to: "14:00", percent: 20 },
            ]
          : [
              {
                days: allDays,
                from: "00:00",
                to: "24:00",
                percent: shifts === 2 ? 20 : 30,
              },
            ],
      overtime,
      noteEn: `${retailNoteEn} ${shifts === 1 ? "Early work must be agreed locally." : "Shift overtime depends on the scheduled shift and is entered manually."} Company-specific BTA and the 150% combined shift/overtime cap require the local agreement. ${fagbrevEn}`,
      noteNb: `${retailNoteNb} ${shifts === 1 ? "Tidlig arbeid må være avtalt lokalt." : "Skiftovertid følger arbeidsplanen og legges inn manuelt."} Bedriftstilpasset arbeidstid og grensen på 150% for samlet skift/overtid krever lokal avtale. ${fagbrevNb}`,
    }),
  );
}
