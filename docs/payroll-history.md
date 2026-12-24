# Past earnings get more accurate

Tidex calculates pay. The employer's payslip records what was paid. When the calculation improves, past earnings in Tidex should improve with it, without the user doing anything. Earnings are not frozen once shown.

Keep what the user entered or chose. Recalculate everything derived from it with the best logic Tidex has.

## What stays and what is recalculated

These are facts or choices, and they stay as saved:

- shifts, their breaks and per-shift supplements
- payroll adjustments, such as back pay
- each pay entry's hourly wage, wage level and start date
- an agreement entry's own wage above or below the table rate (`wage_addition`, see [agreement-wage-addition.md](agreement-wage-addition.md)). The upkeep never changes it, and a new agreement period carries it on top of the new rate
- local supplements (`origin: "local"`) and custom pay
- overtime the user changed, marked `followsAgreement: false` or matching no known agreement definition, except the switched-off overtime pay setup saved on an agreement whose week isn't 40 hours, and an agreement's overtime for set dates (see the agreement upkeep for both)
- tax and break settings

These are derived, and Tidex recalculates them:

- All earnings. The engines compute them from saved data every time, and nothing stores computed pay.
- The agreement rules a pay entry copied when it was saved. The agreement upkeep keeps them in line with the catalogue.

## Rules

1. An engine bug fix applies to every past shift as soon as it ships. Don't put it behind a version or a setting. Describe the change in `docs/PAYROLL_ENGINE_SPEC.md`.
2. A newly supported agreement rule applies to entries saved before Tidex supported it, including entries that copied an earlier period. When the agreement text is verified only from a date, the rule carries that date, as `dailyThresholdFrom` does for a daily overtime limit, and the engines apply it only to shifts from that day. One entry can span the date. `tariffs:versions` serves earlier versions with the rule added, so the editors offer what the upkeep writes.
3. When you correct an agreement definition the catalogue has shipped, add the old definition to `supersededDefinitions` in the same file. The upkeep then replaces it in every entry that copied it.
4. Never move an amount across agreement periods. An entry keeps its period's wage and supplement amounts. A newer version's rates reach a user only through a dated entry from its legal effective date, because back pay may already cover the months between. `tariffMaintenance:correctionProposal` prepares such an entry for review. When the entry has a `wage_addition`, the proposal's wage is the new rate plus that addition, and it keeps the addition.
5. Don't ask the user to confirm a correction that follows from the agreement text. Don't make them pick their agreement again. Ask only when the answer needs a fact Tidex doesn't have, such as whether an employer pays two supplements for the same hours.
6. Older app builds keep working. They calculate with the rules they know. A server correction must not need a newer build to sync, so `payrollCompatibility.ts` lets an agreement's own daily limit and its start day through to older builds, and `lib/olderBuilds.ts` sends builds before 3.1.2 an HK retail entry without its holiday rules.

## The agreement upkeep

`backend/convex/agreementUpkeep.ts` runs every night from `crons.ts`. `lib/agreementUpkeep.ts` decides what changes on each entry, and each write bumps the row's revision so every device pulls it.

The deployment's `AGREEMENT_UPKEEP_USERS` variable decides whose entries `run` changes. It holds `all` or user ids separated by commas. While it is unset, the run writes nothing, so a deployment changes no data until an operator turns it on. `agreementUpkeep:preview` lists every write the next run would make, for all users, without writing. `run` always starts from the first page and skips entries that are up to date, so a rerun is safe and also finishes a run that stopped partway. Each page is one transaction, and a user's edit that lands during it makes Convex run the page again. Each page logs the entries it changed, the entries a write check refused (`failed`), the entries the variable held back (`held`), the entries whose rules match no definition Tidex knows (`unrecognised`), and per agreement how many entries had each outcome, such as `overtime_user` for overtime the user owns. A refused entry keeps its rules, and the run goes on.

For overtime, the upkeep uses the agreement's current settings when the saved copy matches the current version or a superseded one. A copy without the daily limit or its start day still matches, because it predates Tidex's support for them. When the copy matches an earlier agreement period, such as a row of the legacy `tariff_versions` table, the upkeep keeps that period's settings and adds the daily limit with its start day. For supplements, the upkeep replaces a superseded copy of the agreement's rules and keeps the local rules after them. When an earlier period had the same overtime as a superseded definition, `only_with_current_supplements` limits that definition to entries whose supplements copy the current version. `tariffs:versions` serves earlier versions with the same corrections, so the editors don't take a corrected entry's overtime for the user's own.

Every build before 3.5.0 saved overtime off, with no rates and a 40-hour week, when someone finished pay setup on a job without pay. Turning overtime off in the editors saves the agreement's own week, so where that week isn't 40 hours, the copy is no choice of the user's. The upkeep gives such an entry the overtime of the agreement period its supplements copy, and counts it as `overtime_restored`. On an agreement with a 40-hour week, 2.7.0 saved the same copy when someone turned overtime off, so the upkeep leaves it as `overtime_unrecognised`.

The editors, the web app and MCP write `followsAgreement` on agreement entries. Older builds drop the key when they save, so the upkeep compares the saved copy with the known definitions instead. Saving through an older build can drop the daily limit for a day until the next run restores it.

The editors show overtime rules for set dates but can't add, change or remove them. So when a correction adds such rules and an overtime hour without them would pay less than an ordinary one, the superseded definition is marked `dates_reach_own_overtime`. The upkeep then adds the dated rules that have a supplement for the same dates to overtime the user set, on entries whose supplements copy the current version, and leaves the user's limits and percentages alone. The agreement's other dated overtime rules, such as HK's 100% on the days before a helligdag, stay out of overtime the user set. Where rules overlap, the engines use the highest percentage. The upkeep skips overtime that is off or keeps supplements.

## Builds before 3.1.2 and HK retail's holiday rules

Builds before 3.1.2 send no payroll revision and drop `dates` when they read a rule, so a dated rule would pay every day. The server stores HK retail entries with their dated rules for the eves, the red days and the days before a helligdag, and `lib/olderBuilds.ts` leaves those rules out of everything it sends such a build. The phone keeps calculating with the rules it had, and every shift and pay entry on the job still syncs. The server decides from the revision in each request, so it doesn't matter which other devices or builds the person uses.

- `sync:pull` keeps the cursor before the first such row. After the update the app pulls the whole row again, although its revision is the same.
- When the build sends the rules back unchanged, the server keeps the stored ones. When it changes them in custom pay or on one shift, the server adds the holiday rules to what it sent. When it changes overtime on an agreement entry, the next upkeep run adds them. When it moves the entry to another agreement, they go.
- When it adds a pay entry and sends the rules of the entry before it unchanged, the server stores that entry's full rules.
- A friend on such a build sees earnings without the holiday rules.

Code from before `lib/olderBuilds.ts` holds these entries back and refuses those builds' saves on the job. So once a stored entry has the holiday rules, never deploy such code. Undo the rules with a change that keeps `lib/olderBuilds.ts` and lists the dated definition in `supersededDefinitions`, and let the upkeep run.

## Known limits

- An entry that copied an earlier period's rates keeps them even where its dates fall in a later period. Changing them is a wage correction under rule 4.
- A daily limit's start day is the earliest agreement text Tidex has checked, not the day the rule began. Shifts before it count weekly overtime only, which can show less overtime than the employer owed.
- HK–Virke's 2026 back pay up to 31 May 2026 is in `payroll_adjustments`. Resolving those months' wages by the agreement's legal effective date would count it twice.
- A build before 3.1.2 pays HK retail's eves and red days as ordinary days. When it edits the rules while it adds an entry with custom pay copied from HK retail, the new entry doesn't get the holiday rules, because the upkeep leaves custom pay alone.
- Older builds count weekly overtime only, so they show less overtime than current builds for the same shifts.
- An older build doesn't get an entry with rules it can't read, such as a daily limit the user set, or for builds before 3.1.2 an entry on an agreement other than HK retail with dated rules. `sync:pull` holds the entry back until the app is updated. Each pull starts again at the held entry, so the build gets every other entry, and only the held one waits for the update. The server refuses that build's edits to the job and its shifts, which the build shows as a failed sync, because it has no message for this.
