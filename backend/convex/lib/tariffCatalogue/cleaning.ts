import type { SupplementRule } from "../shared/payroll/types";
import {
  allDays,
  calendars,
  datedPercent,
  daysBeforeHolidays,
  flatFagbrevEn,
  flatFagbrevNb,
  mayEvesNoteEn,
  mayEvesNoteNb,
  holidayDates,
  scopeEn,
  scopeNb,
  standardOvertime,
  tariff,
  type CategoryInput,
  type CatalogueEntry,
} from "./model";

/** Section 7 pays 100% "etter kl. 21.00" with no end time. Tidex pays it to midnight, and the note names the other reading. */
const nightOvertimeEn =
  "Overtime after 21:00 pays 100% until midnight and 50% from midnight. The agreement states no end time, so if your employer pays 100% through the night, change the overtime rates.";
const nightOvertimeNb =
  "Overtid etter kl. 21 gir 100 % fram til midnatt og 50 % fra midnatt. Avtalen oppgir ingen sluttid, så betaler arbeidsgiveren din 100 % gjennom natten, endrer du overtidssatsene.";
export const cleaningTariffs: CatalogueEntry[] = [];
for (const employer of ["nho", "virke"])
  for (const hours of [37.5, 35.5, 33.6]) {
    const adjustment = hours === 37.5 ? 1 : hours === 35.5 ? 1.0563 : 1.1161;
    const bands = [247.29, 250.66, 257.39, 261.24];
    const labelsEn = ["0–2 years", "2–4 years", "4–10 years", "Over 10 years"];
    const labelsNb = ["0–2 år", "2–4 år", "4–10 år", "Over 10 år"];
    const categories: CategoryInput[] = [
      [-1, "Under 18", "Under 18 år", 196.05 * adjustment],
      ...bands.map(
        (r, i): CategoryInput => [
          i + 1,
          labelsEn[i],
          labelsNb[i],
          r * adjustment,
        ],
      ),
      ...bands.map(
        (r, i): CategoryInput => [
          i + 11,
          `${labelsEn[i]}, qualified`,
          `${labelsNb[i]}, med fagbrev`,
          // Section 1 point 5 converts "timesatsene", and section 2 gives the 15.50 as a supplement on top.
          r * adjustment + 15.5,
        ],
      ),
    ];
    const rules: SupplementRule[] = [
      {
        days: allDays,
        from: "21:00",
        to: "06:00",
        rate: 29,
        stackingGroup: "night",
      },
      {
        days: [6],
        from: "18:00",
        to: "24:00",
        percent: 50,
        excludedDates: holidayDates,
        stackingGroup: "calendar",
      },
      {
        days: [7],
        from: "00:00",
        to: "24:00",
        percent: 75,
        excludedDates: holidayDates,
        stackingGroup: "calendar",
      },
      datedPercent(holidayDates, "00:00", "24:00", 100, {
        stackingGroup: "calendar",
      }),
      datedPercent(
        calendars.flatMap((c) => [
          c.easterEve,
          c.whitEve,
          c.christmasEve,
          c.newYearEve,
        ]),
        "13:00",
        "24:00",
        100,
        { stackingGroup: "calendar" },
      ),
    ];
    // NHO section 7.1 makes work past 9 hours a day overtime, and 7.4 holds part-timers to the same limits.
    const overtime = {
      ...standardOvertime(hours, "00:00", "00:00", true),
      // Checked only in the 2026-2028 text.
      ...(employer === "nho" ? { dailyThresholdHours: 9, dailyThresholdFrom: "2026-06-01" } : {}),
    };
    overtime.rules.push({
      days: allDays,
      from: "00:00",
      to: "24:00",
      percent: 100,
      appliesOnHolidays: true,
      // The agreements name 1 and 17 May apart from the helligdager, so 30 April and 16 May are left out.
      dates: daysBeforeHolidays,
    });
    const adult = tariff({
      id: `cleaning_${employer}_${String(hours).replace(".", "")}`,
      en: `Cleaning, ${employer === "nho" ? "NHO" : "Virke"}, ${hours} h`,
      nb: `Renhold, ${employer === "nho" ? "NHO" : "Virke"}, ${String(hours).replace(".", ",")} t`,
      legalDate: employer === "nho" ? "2026-06-01" : "2026-05-01",
      source:
        employer === "nho"
          ? "https://www.nhosh.no/contentassets/38c2c52065f34c9c8efb8ba648fcef41/tariffbrev-2026-renhold.pdf"
          : "https://www.virke.no/tariff-og-lonn/finn-tariffavtale/renholdsoverenskomsten/",
      sources: [
        employer === "nho"
          ? "https://arbeidsmandsforbundet.no/wp-content/uploads/2025/01/Renholdsbedrifter%E2%80%93NHO-Service-og-Handel%E2%80%93overenskomst-2024-2026.pdf"
          : "https://www.virke.no/globalassets/6.tariff-og-lonn/tariffavtaler/renholdsoverenskomsten-2024-2026-virke-naf.pdf",
      ],
      categories,
      rules,
      overtime,
      noteEn: `${scopeEn} Qualified categories include fagbrev. Reduced-week rates include statutory conversion. ${hours === 37.5 ? "" : `${flatFagbrevEn(15.5)} `}${employer === "nho" ? `Overtime starts after 9 hours in a day or ${hours} hours in a week.` : "Weekly overtime only."} Daily work-plan thresholds, notice-related premiums, rammetimetall and minimum call-outs need manual adjustment. ${mayEvesNoteEn()} ${nightOvertimeEn}`,
      noteNb: `${scopeNb} Fagbrev er inkludert i fagarbeidersatsene. Redusert uke er omregnet etter avtalen. ${hours === 37.5 ? "" : `${flatFagbrevNb(15.5)} `}${employer === "nho" ? `Overtid begynner etter 9 timer på en dag eller ${String(hours).replace(".", ",")} timer i uken.` : "Bare ukentlig overtid."} Daglig arbeidsplan, varslingsrelaterte tillegg, rammetimetall og minstebetaling ved tilkalling må tilpasses manuelt. ${mayEvesNoteNb()} ${nightOvertimeNb}`,
    });
    cleaningTariffs.push(adult);
    if (hours === 37.5) {
      cleaningTariffs.push(
        tariff({
          id: `cleaning_${employer}_apprentice`,
          en: `Cleaning, ${employer === "nho" ? "NHO" : "Virke"}, apprentices, 37.5 h`,
          nb: `Renhold, ${employer === "nho" ? "NHO" : "Virke"}, lærlinger, 37,5 t`,
          legalDate: adult.version.legal_effective_date,
          source: adult.version.source_url,
          sources: adult.version.source_urls,
          categories: [
            [21, "Apprentice, year 1", "Lærling, første år", 133.08],
            [22, "Apprentice, year 2", "Lærling, andre år", 133.08],
          ],
          rules,
          overtime: {
            ...overtime,
            baseRate: bands[0],
            retainedSupplements: rules,
          },
          noteEn:
            `Published apprentice rates for 37.5-hour weeks. Overtime uses the unskilled adult entry wage, including its supplements. Work-plan triggers and local arrangements require manual adjustment. ${mayEvesNoteEn()} ${nightOvertimeEn}`,
          noteNb:
            `Publiserte lærlingesatser for 37,5-timersuke. Overtid bruker begynnerlønnen for ufaglærte voksne, med tilhørende tillegg. Arbeidsplan og lokale avtaler må tilpasses manuelt. ${mayEvesNoteNb()} ${nightOvertimeNb}`,
        }),
      );
    }
  }
