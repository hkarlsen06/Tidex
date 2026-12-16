# Past earnings get more accurate

Tidex calculates pay. The employer's payslip records what was paid. When the calculation improves, past earnings in Tidex should improve with it, without the user doing anything. Earnings are not frozen once shown.

Keep what the user entered or chose. Recalculate everything derived from it with the best logic Tidex has.

## What stays and what is recalculated

These are facts or choices, and they stay as saved:

- shifts, their breaks and per-shift supplements
- payroll adjustments, such as back pay
- each pay entry's hourly wage, wage level and start date
- local supplements (`origin: "local"`) and custom pay
- overtime the user changed, marked `followsAgreement: false` or matching no known agreement definition
- tax and break settings

These are derived, and Tidex recalculates them:

- All earnings. The engines compute them from saved data every time, and nothing stores computed pay.
- The agreement rules a pay entry copied when it was saved. The agreement upkeep keeps them in line with the catalogue.

## Rules

1. An engine bug fix applies to every past shift as soon as it ships. Don't put it behind a version or a setting. Describe the change in `docs/PAYROLL_ENGINE_SPEC.md`.
2. A newly supported agreement rule applies to entries saved before Tidex supported it. An entry that copied the current agreement version gets it in full. An entry that copied an earlier period gets it from the first date its text is verified, listed in `dailyOvertimeSince` in `backend/convex/lib/tariffCatalogue/history.ts`, or else the current version's legal effective date. `tariffs:versions` serves earlier versions with the rule added from that date, so the editors offer what the upkeep writes.
3. When you correct an agreement definition the catalogue has shipped, add the old definition to `supersededDefinitions` in the same file. The upkeep then replaces it in every entry that copied it.
4. Never move an amount across agreement periods. An entry keeps its period's wage and supplement amounts. A newer version's rates reach a user only through a dated entry from its legal effective date, because back pay may already cover the months between. `tariffMaintenance:correctionProposal` prepares such an entry for review.
5. Don't ask the user to confirm a correction that follows from the agreement text. Don't make them pick their agreement again. Ask only when the answer needs a fact Tidex doesn't have, such as whether an employer pays two supplements for the same hours.
6. Older app builds keep working. They calculate with the rules they know. A server correction must not need a newer build to sync, so `payrollCompatibility.ts` lets an agreement's own daily limit through to older builds.

## The agreement upkeep

`backend/convex/agreementUpkeep.ts` runs every night from `crons.ts`. `lib/agreementUpkeep.ts` decides what changes on each entry, and each write bumps the row's revision so every device pulls it. A second run changes nothing. `agreementUpkeep:preview` shows what a run would change, page by page, without writing.

For overtime, the upkeep uses the agreement's current settings when the saved copy matches the current version or a superseded one. A copy without a daily limit still matches, because it predates Tidex's support for the limit. When the copy matches an earlier agreement period, such as a row of the legacy `tariff_versions` table, the upkeep keeps that period's settings and adds only the daily limit, from its verified date. A job's base entry has no start date, so its first shift stands in. For supplements, the upkeep replaces a superseded copy of the agreement's rules and keeps the local rules after them. A row the write checks refuse is skipped and logged, and the run goes on.

The editors, the web app and MCP write `followsAgreement` on agreement entries. Older builds drop the key when they save, so the upkeep compares the saved copy with the known definitions instead. Saving through an older build can drop the daily limit for a day until the next run restores it.

## Known limits

- An entry that copied an earlier period's rates keeps them even where its dates fall in a later period. Changing them is a wage correction under rule 4.
- A base entry that copied an earlier period gets the daily limit only if the job's first shift is on or after the limit's verified date. Recurring shifts don't count toward that date.
- HK–Virke's 2026 back pay up to 31 May 2026 is in `payroll_adjustments` (`docs/hk-virke-2026-backpay.md`). Resolving those months' wages by the agreement's legal effective date would count it twice.
- Older builds count weekly overtime only, so they show less overtime than current builds for the same shifts.
