# Your own hourly wage on agreement pay

People on a collective agreement often earn more than the agreement's table rate for their level, for
example with a trade certificate supplement (fagbrevstillegg) or local pay. Before this change the
editors forced the table rate, so people switched to custom pay and lost the agreement's supplements,
overtime and upkeep, or added an all-day local supplement that the agreement's evening supplements
swallowed. Now an agreement entry can carry its own hourly wage.

## Data

`wage_snapshots.wage_addition` (optional number): the entry's hourly wage minus the table rate of its
level in its agreement period, in the job's currency per hour.

- It can be negative, for a wage below the table. It is never 0: an entry at the table rate omits it.
- Only entries with both `tariff_type_id` and `wage_level` carry it.
- `hourly_wage` stays the whole wage, so `hourly_wage = round2(table rate + wage_addition)`. Both pay
  engines price from `hourly_wage`, so gross needs no payroll revision gate. Older builds see a
  correct `hourly_wage` and ignore the key.
- A positive addition shows as its own supplement, «Fast tillegg», with base pay at the table rate.
  The engines split it out after overtime, so gross stays the same. A negative one stays in the base.
  See **Own-wage addition** in [PAYROLL_ENGINE_SPEC.md](PAYROLL_ENGINE_SPEC.md).
- It is a user choice. The agreement upkeep never changes it. A new agreement period carries it: the
  dated entry `tariffMaintenance:correctionProposal` prepares gets `round2(new rate + wage_addition)`
  and the same `wage_addition`. Users correct it if their local pay didn't follow the table.

### Server rules (`backend/convex/wageSnapshots.ts`)

- Reject a `wage_addition` that is not a finite number, is 0, or is above 10 000 in size.
- Drop it when the row has no `tariff_type_id` or no `wage_level` (an older build switched to custom pay).
- Drop it when a write changes `hourly_wage`, `wage_level` or `tariff_type_id` and neither sets nor
  clears `wage_addition`. That write comes from an older build, whose `hourly_wage` is then the whole
  wage. So new clients must send `wage_addition` (or clear it) with every write that sets any of those
  three fields, even when its value did not change. A field counts as changed only when its value
  differs from the saved one, because older builds resend fields they marked dirty.

## Editors (iOS, web, onboarding on both)

On agreement pay, below the level list:

- An editable **Timelønn / Hourly wage** amount, prefilled with the table rate for the chosen level.
- Directly under it, always: «Har du fagbrevstillegg eller lignende som øker timelønnen, endre
  timelønnen her.» / "If a trade certificate supplement or similar raises your hourly wage, change it
  here."
- When the wage differs from the table: «18,50 kr over tariff (271,64 kr)» or «… under tariff (…)»
  / "18.50 kr above the agreement rate (271.64 kr)" or "… below …", with a **Bruk tarifflønn / Use
  agreement rate** button that sets the addition back to 0.
- A wage below the table is allowed.
- Changing the level keeps the addition, so the wage follows the new level's rate.
- Choosing another agreement resets the addition to 0, since its table is different.
- An entry saved before this change has no addition, and the editor shows its saved `hourly_wage`
  until the user picks a level.
- The pay summary reads «Trinn 6 · +18,50 kr» when there is an addition.

## Moving existing all-day top-ups

About a dozen users on an agreement added a local supplement of a fixed rate for every hour of every
day (00:00/00:01 to 23:59/24:00, all seven days, no date limits) to raise their wage.
`tariffMaintenance:moveWageTopUps` lists them (`dryRun: true`) and, when run, raises each matching
entry's `hourly_wage` by the rule's rate, adds the rate to `wage_addition` and removes the rule. Older
builds handle the result, because they price from `hourly_wage`. It matches only local rules with a
fixed rate and no dates or percentage, on live entries with an agreement and a level. Like the other
`tariffMaintenance` functions it takes `exclude_user_ids` (the App Review account), and it reads one
page of entries per call: pass the returned `cursor` until `done`.
