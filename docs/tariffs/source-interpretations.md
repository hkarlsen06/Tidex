# Tariff source decisions

Verified on 6 November 2026. The holiday and UB rules below were checked again on 1 December 2026. The catalogue files record the source URLs for every rate. This document records interpretations that affect calculation behavior and the limits that require employer-specific inputs.

## Preserve entitlement boundaries

HK-Virke, NHO Handelsoverenskomsten, NHO Butikkoverenskomsten, and energy stations explicitly exclude ordinary UB when overtime is paid. Their reviewed configurations retain that exclusion. Riksavtalen section 4.3.6 explicitly retains the ordinary additions during overtime without applying the overtime percentage to UB. Its reviewed configuration adds the base overtime premium and the applicable ordinary UB separately.

Sources: [HK section 14.3](https://www.virke.no/globalassets/6.tariff-og-lonn/protokoller-og-lonnssatser/landsoverenskomsten-hk/landsoverenskomsten-2024-2026-virke-hk-korrigert-14.11.2024.pdf), [Handelsoverenskomsten sections 3.9.4 and 3.11](https://hk.no/shared-files/6846/), [Butikkoverenskomsten sections 10 and 11](https://hk.no/shared-files/7703/), [energy stations section 2.6.2](https://www.virke.no/globalassets/6.tariff-og-lonn/protokoller-og-lonnssatser/bensinstasjonoversenskomsten-virkehk/energistasjonsoverkomsten-2024-2026-virke-hk2.pdf), and [Riksavtalen section 4.3.6](https://www.nhoreiseliv.no/contentassets/3b3a903b8ed84576a60df30606b3fe5b/riksavtalen-2024---2026.pdf).

Handel's exclusion is specifically section 3.9.1 ordinary UB. Section 3.9.2 holiday-eve pay continues during overtime, so it is an explicit retained subset. At level 1, an Easter Eve overtime hour before 13:00 is 195.80 base plus 195.80 holiday-eve pay plus 97.90 overtime, totaling 489.50. Energy stations use the equivalent distinction between sections 2.5 and 2.6. Their Easter Eve holiday payment begins at 15:00, and weekday morning overtime switches from 100% to 50% at 06:00.

## Holiday pay alongside ordinary UB

Handelsoverenskomsten 2026-2028 section 3.9.2 says: "For arbeid på jul- nyttårs- og pinseaften etter kl. 13.15 betales 100 % tillegg per time. For arbeid på påskeaften betales minst 100 % tillegg per time hele døgnet." Section 3.9.4 is the only limit on section 3.9.1 UB: "Det skal ikke betales tillegg etter 3.9.1 for timer som det betales overtidsgodtgjøring, turnus- eller skifttillegg for." No clause excludes UB on an eve, so the eve rules have their own group and add to UB. At level 1, Easter Eve 18:00-19:00 pays 195.80 base, 195.80 eve pay and 120 UB, 511.60 in total. The same hour as overtime pays base, eve pay and the 100% premium, without UB.

Energy stations section 2.5.2 says: "Det kan ikke ytes tillegg etter § 2.5.2 og § 2.6.1 samtidig." The 5 October 2026 protocol leaves sections 2.5 and 2.6 unchanged. Holiday pay and UB stay in one group, and the higher amount applies.

PBL section 5.1.2 says: "Det kan ikke betales flere tillegg etter pkt. 5 for sammenfallende tidsrom, dog betales tillegg etter pkt. 5.2 for samme tidsrom som det betales etter pkt. 5.3, 5.4 eller 5.5." Weekend pay (5.3) and holiday pay (5.4) therefore share one group, and evening and night pay (5.2) adds to either. KS keeps separate weekend and holiday groups. PBL does not copy them.

Sources: [Handelsoverenskomsten sections 3.9.2 and 3.9.4](https://hk.no/shared-files/6846/), [energy stations section 2.5.2](https://www.virke.no/globalassets/6.tariff-og-lonn/protokoller-og-lonnssatser/bensinstasjonoversenskomsten-virkehk/energistasjonsoverkomsten-2024-2026-virke-hk2.pdf), [energy stations 2026 protocol](https://www.virke.no/globalassets/6.tariff-og-lonn/protokoller-og-lonnssatser/energistasjonsoverenskomsten-hk/protokoll-05.10.26---hovedoppgjoret-2026---energistasjonsoverenskomsten-virke-hk.pdf), [PBL section 5.1.2](https://pbl.no/tariff-og-loenn/hovedavtale-og-hovedtariffavtale-2024-2026).

## Holiday eves outside ordinary time

HK-Virke section 2.17 says: "På jul-, nyttårs- og pinseaften slutter ordinær arbeidstid kl. 13.15." Section 3.3 pays "Overtidsarbeid ... med 100 %" including "5. etter kl. 13.15 på jul-, nyttårs- og pinseaften". Section 3.1 limits overtime pay for part-timers: "Deltidsansatte får overtidsbetaling hvis de arbeider utover sin avtalte arbeidstid når: 1. de arbeider ut over 37,5 timer en enkelt uke, eller 2. den totale arbeidstid den enkelte dag overstiger 9 timer." The 100% is overtime pay, and a part-timer earns it only past those limits, so HK has no eve rule. At level 1, a part-timer's Christmas Eve hour 18:00-19:00 pays 195.04 base and 22 UB. The coverage note states the rule. A weekly overtime hour after 13:15 on these eves still gets the weekday 50%, where section 3.3 gives 100%. The Grossist and energy-station agreements have their own eve clauses.

Butikkoverenskomsten section 6.2 says: "Jul- og nyttårsaften slutter arbeidet senest kl. 13.00." Section 11.1 defines overtime as "arbeid som forlanges utført utenfor arbeidstakerens ordinære arbeidstid i henhold til den avtalte arbeidstidsinndeling for heltidsansatte" and has no separate limit for part-timers. Section 11.4 pays "100 % - For overtidsarbeid på søn- og helligdager og på dager før søn- og helligdager etter den ordinære arbeidstids slutt." Section 10.1 says "Det skal ikke betales ulempetillegg for timer det betales overtidsgodtgjørelse for." Every hour after 13:00 on those two eves is therefore 100% overtime without UB. A dated 100% supplement in the shared group outranks UB below the weekly threshold, and a dated 100% overtime rule covers the hours above it. At level 1, Christmas Eve 18:00-19:00 pays 397.36 instead of 219.68. The 7 September 2026 protocol changes only section 11.5 in that chapter. On other days before a holiday, 100% starts when the ordinary working day ends. The app does not know that time, so those hours keep the weekday rates.

Riksavtalen section 4.3 point 3.1 is headed "Tillegg for arbeid på lørdager og søndager som ikke er helligdagsaftener eller høytids – og helligdag". Point 3.4 says: "Tilleggene i punkt 3.1, 3.2 og 3.3 utbetales ikke når nevnte dager faller på helligdagsaftener eller høytids – og helligdag jfr. § 4.2". The exclusion covers the whole eve, not only the hours after 15:00 that section 4.2 pays. The catalogue still drops ordinary supplements for a shift that starts on an eve. At level 1, Whit Eve 2027 14:00-16:00 pays 215.29 eve pay and no weekend UB. The same hours on an ordinary Saturday pay 63.04 UB.

Sources: [HK-Virke 2026-2028 sections 2.17, 3.1 and 3.3](https://www.virke.no/globalassets/6.tariff-og-lonn/protokoller-og-lonnssatser/landsoverenskomsten-hk/landsoverenskomsten-2026-2028-virke-hk2.pdf), [Butikkoverenskomsten 2024-2026 sections 6.2, 10.1, 11.1 and 11.4](https://hk.no/shared-files/7703/), [Butikk 2026 protocol](https://www.nhosh.no/contentassets/6aa225fee04043d9b9a6bc9e0a1986a3/protokoll-butikkoverenskomsten-2026-07-09.pdf), [Riksavtalen 2024-2026 section 4.3](https://www.nhoreiseliv.no/contentassets/3b3a903b8ed84576a60df30606b3fe5b/riksavtalen-2024---2026.pdf).

## HK-Virke kiosks

The kiosk appendix, "Kiosker" on pages 75-76 of Landsoverenskomsten 2026-2028, replaces sections 1.1.1, 2.8, 2.17 and 14.3 of the retail agreement and adds a seniority supplement to section 14.1. It is its own pair of tariffs, `hk_kiosk` and `hk_kiosk_355`, and `hk_retail` is unchanged. The readings below were checked on 16 December 2026 against the PDF with SHA-256 `c01a2bffe53382497c28f579d5e9986033cc6d8ab17a623aac3a1766014b6d6d`.

Section 5 says: "Ordinær arbeidstid fra og med mandag til og med lørdag som ifølge tjenesteplanen legges mellom kl. 21.00 og 24.00, betales med et tillegg på kr 45,- pr. time. Arbeid mellom kl. 24.00 og 06.00 betales med et tillegg på kr 110,- pr. time." The 45 kr covers only ordinary hours, so overtime drops it. The 110 kr covers all work, so overtime keeps it. Section 5 replaces section 14.3, and with it the retail rule that UB stops during overtime. There is no evening pay before 21:00 and no Saturday afternoon pay. The standard retail agreement pays nothing after midnight, so a 110 kr night payment on a retail payslip points to the kiosk appendix or a local agreement. In the app that is the kiosk tariff or a local supplement on `hk_retail`.

Section 3 says: "Arbeid utover kl. 13.15 på jul-, nyttårs- og pinseaften, samt alt arbeid på søndager, bevegelige helligdager, påskeaften, 1. og 17. mai, betales med et tillegg på kr 115,- pr. time." In Norwegian agreements, "bevegelige helligdager" are the public holidays that can fall on a weekday, so Christmas Day, Boxing Day and New Year's Day are included. Virke's guidance for HK-Virke pays Sunday pay on those three days. The 115 kr covers all work, so overtime keeps it. The appendix moves closing time on the eves to 15:00 or 16:00, but the 115 kr still starts at 13:15.

Section 6 adds 2, 3 or 5 kr an hour after one, two or three years in the company. The categories combine each retail level with those steps, so level 2 after three years is category 302.

Open readings, for a tillitsvalgt or Virke to settle:

- Sections 3 and 5 don't limit each other, so the catalogue adds them. A Sunday hour from 00:00 to 06:00 pays 225 kr on top of the wage. At level 1 under one year, Sunday 02:00-04:00 pays 2 × (195.04 + 110 + 115) = 840.08. An employer that pays only the higher amount would pay 620.08.
- `hk_kiosk_355` divides monthly pay by 154 hours, the divisor the agreement's own table for 35.5-hour two-shift work uses on page 74. Section 3.4 divides by the weekly hours × 4 1/3, which is 153.83 and gives 206.03 instead of 205.81 at level 1.
- Retail section 3.3 pays 100% overtime after 13:15 on Christmas, New Year's and Whit Eve. The kiosk appendix replaces section 2.17, which ends ordinary time at 13:15, and keeps the kiosks open until 15:00 or 16:00. The catalogue reads those hours as ordinary time with 115 kr and has no eve overtime rule, as for `hk_retail`.
- Retail section 3.1 pays a part-timer overtime only beyond 37.5 hours a week or 9 hours a day. The catalogue uses the weekly threshold only.

Sources: [Landsoverenskomsten 2026-2028, kiosk appendix and sections 3.1, 3.3 and 3.4](https://www.virke.no/globalassets/6.tariff-og-lonn/protokoller-og-lonnssatser/landsoverenskomsten-hk/landsoverenskomsten-2026-2028-virke-hk2.pdf), [Virke on holiday pay](https://www.virke.no/arbeidsgiverstotte/arbeidstid-overtid/helligdager/).

## Security ordinary additions continue during overtime

The security agreement section 5.5 establishes separate night, weekend, and holiday entitlements for service in those periods. Section 6.5 specifies a 100% overtime premium during the periods covered by section 5.5 b and c, and on Saturday after noon. Section 6.6 assigns 50% to other overtime. Neither provision excludes the section 5.5 entitlement during overtime.

The reviewed interpretation therefore retains ordinary additions, sums the separate night and weekend amounts, and calculates the overtime premium on personal pay. It does not copy the HK exclusion. The holiday addition has its own fixed basis, the entry monthly wage divided by 162.5. Section 5.6 continuous shift arrangements are excluded from these presets because that section replaces section 5.5 and needs a different shift arrangement.

Regression examples use the published entry rate. Monday 21:00-23:00 with the second hour overtime totals 671.55. The corresponding Sunday shift totals 890.66. These exercise 50% and 100% overtime while retaining the applicable ordinary additions.

This is an interpretation for the reviewer to assess against the exact text. It does not establish a worker's contracted schedule, call-out entitlement, or daily overtime boundary. The catalogue notes those limits.

Sources: [security agreement sections 5 and 6](https://www.virke.no/globalassets/uploaded-files/finn-tariffavtale/vekteroverenskomsten-2024-2026-nho-service-og-handel-naf.pdf), [2026 wage table](https://www.nhosh.no/contentassets/385855c87911442eaf6c8fccaf866049/tariffbrev-2026-vekter.pdf).

Section 5.1 gives apprentices half the adult additions during their training plan. Separate apprentice presets apply half the night, weekend, and holiday payments. Work outside the training plan uses the adult starting wage and full additions. Weekly overtime uses that adult basis. Other work-plan changes require manual adjustment. For an apprentice in the first training year, an ordinary Sunday hour at 22:00 is 104.29 plus 14.00 night pay plus 24.00 weekend pay, totaling 142.29.

## Cleaning ordinary additions continue during overtime

NHO and Virke cleaning agreements establish overtime premiums in section 7 and night/weekend/holiday entitlements in section 8. The section 8 entitlements are expressed for work in the specified periods. They do not contain the explicit overtime exclusion found in the retail agreements.

The reviewed interpretation retains the applicable section 8 addition while paying section 7 overtime. Night pay is a separate group. Weekend and holiday percentage rules take the maximum within their calendar group, so a Sunday public holiday does not receive both calendar percentages. Local improvements remain outside the preset.

The regression example is Monday 21:00-23:00 at the adult starting rate with the second hour overtime. It totals 799.87 for either employer agreement. Daily overtime and notice-related pay need the actual work plan, so this example deliberately exercises the weekly calculation only.

Sources: [NHO cleaning agreement sections 7 and 8](https://arbeidsmandsforbundet.no/wp-content/uploads/2025/01/Renholdsbedrifter%E2%80%93NHO-Service-og-Handel%E2%80%93overenskomst-2024-2026.pdf), [Virke cleaning agreement sections 7 and 8](https://www.virke.no/globalassets/6.tariff-og-lonn/tariffavtaler/renholdsoverenskomsten-2024-2026-virke-naf.pdf).

Both agreements set an adult unskilled minimum for apprentice overtime. Separate 37.5-hour apprentice presets use 133.08 for ordinary hours and 247.29 for the whole overtime hour, including its premium and percentage additions. An ordinary weekday overtime hour therefore pays 370.935 before display rounding. Reduced-week apprentice rates were not established by the sources and are not offered.

## Riksavtalen holidays follow the start of the shift

Section 4.2.1 attaches holiday payment to a shift started on the qualifying day, including its hours after midnight. A shift that starts the previous day does not gain the holiday entitlement merely by crossing midnight. The catalogue uses explicit shift-start restrictions. Holiday eves start at 15:00 and carry into the following day for qualifying shifts.

The section contains an exception for night guards starting after midnight on the following morning. Those shifts retain the holiday payment through the whole shift. An explicit original shift-start cutoff before 06:00 distinguishes a 00:00-08:00 shift on 2 January from an ordinary shift starting at 22:00 that evening. Ordinary night and holiday payments share a maximum group because section 4.3.4 excludes the ordinary additions on holidays and holiday eves.

The final rate table gives 24.87 for manual work by night guards. The earlier voting brochure says 24.84. The final table wins. This is an additional manual-work payment, not the ordinary night rate. Section 4.3.4 excludes ordinary evening, weekend, and night provisions on qualifying holidays; it does not exclude section 4.3.5 manual-work pay.

Sources: [Riksavtalen sections 4.2 and 4.3](https://www.nhoreiseliv.no/contentassets/3b3a903b8ed84576a60df30606b3fe5b/riksavtalen-2024---2026.pdf), [final 2026 rate table](https://www.fellesforbundet.no/globalassets/lonn-og-tariffsaker/tariffavtaler/overenskomster-20262028/satser-landsoverenskomst-fra-1.-juni-2026.pdf).

## Public-sector hourly equivalents and overtime bases differ

KS chapter 4 uses published annual minima divided by the annual hours for the selected weekly schedule. Teaching is excluded because its hourly conversion uses a separate formula. The revised ordinary supplements apply from October. Night extension past 06:00 is not applied indiscriminately to morning work.

The master's degree plus additional qualification row is for teaching roles. It is excluded from all non-teaching KS presets, rather than relabeled as a general non-teaching qualification.

PBL ordinary hourly pay uses annual salary divided by 1950. Its overtime premium uses annual salary divided by 1850. The premium multiplier changes only the overtime addition; it does not change the ordinary base wage. KS uses the same 1850 premium divisor for non-teaching roles.

Holiday overtime is 133 1/3%, including Easter Eve and specified eves from noon. Dated overtime windows implement those boundaries. A generic weekday 50% or public-holiday 100% would be wrong. KS rota overtime depends on time before and after the contracted shift, so automatic rota overtime is disabled. The catalogue explicitly calls for manual adjustment there.

Sources: [KS agreement sections 5, 6, 12.3, and chapter 4](https://www.ks.no/globalassets/fagomrader/lonn-og-tariff/tariff-2024/hovedtariffavtalen-2026-2028---interaktiv-til-nettsiden.pdf), [KS October implementation guidance](https://www.ks.no/fagomrader/lonn-og-tariff/hovedtariffavtalen/endringer-i-tilleggene-i-hta-kapittel-1--5-fra-forste-oktober/), [PBL sections 5, 6, and 17.3](https://pbl.no/tariff-og-loenn/hovedavtale-og-hovedtariffavtale-2024-2026).

## No inferred historical compensation

The reviewed catalogue activates on 6 November. Its legal effective dates remain in metadata. New future wage setup and past compensation are different operations. HK already received a separate backpay operation. NHO security, NHO cleaning, NHO Handelsoverenskomsten, Butikkoverenskomsten, and energy-station protocols contain historical allowance or eligibility exclusions. A rate difference alone cannot establish the amount owed.

The maintenance command prepares read-only proposals, retains higher saved base pay, and requires an explicit source revision. It never chooses a worker's qualification, overwrites custom supplements, or edits historical snapshots.
