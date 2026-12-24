# Tidex Payroll Engine Specification

> **Version:** 3.8
> **Last Updated:** 2026-12-24
> **Source of Truth:** The app's payroll code (`ios/Shared/SharingComputeCore.swift` and `ios/TidexApp/Services/Payroll`). `backend/convex/lib/shared/payroll` is its TypeScript port, held to the app by `ios/TidexAppTests/Fixtures/PayEngineVectors.json`.
> **Purpose:** Enable re-implementation in any language (Swift, Kotlin, Go, etc.) with identical results

---

## A) Overview

The Tidex payroll engine computes wage earnings for work shifts. It takes shift data (date, start/end time) and wage settings (hourly rate, supplements, tax, break deductions) to produce deterministic earnings values.

### Inputs
- **Shift data**: `shift_date` (ISO), `start_time` (HH:MM), `end_time` (HH:MM), optional `note`, optional custom pause windows, optional custom supplements, `job_id`
- **Wage snapshot**: Hourly wage, supplement rules, tax settings, break deduction settings, `tariff_type_id`, `job_id`
- **Job**: Name, color, immutable `currency`, `payroll_day`, `half_tax_month`, `monthly_goal` (now the primary source; user settings mirrored for legacy clients)
- **Payroll adjustments**: Manual payout-level bonuses, retro pay, corrections, and other additions with payout date, job scope, amount, currency, and tax treatment
- **User settings**: Global preferences; `payroll_day`/`half_tax_month`/`monthly_goal` kept as fallback during compatibility window

### Outputs
- `durationHours`: Raw duration before break deduction
- `paidHours`: Duration after break deduction
- `basePay`: Earnings from base hourly rate (job currency)
- `supplementPay`: Earnings from supplement overlays (job currency)
- `gross`: Total before tax (`basePay + supplementPay`)
- `wagePeriods`: Post-deduction paid periods
- `originalWagePeriods`: Periods before break or pause deduction
- `breakAudit`: Deduction method, source, deducted hours, applied pause windows, and notes
- Downstream totals: `taxAmount`, `net`, completed gross/net, projection values, and payroll adjustment gross/net totals

### Key Invariants
1. **Deterministic**: Same inputs always produce same outputs
2. **Pure computation**: Zero I/O, all inputs explicit
3. **Cross-midnight support**: Shifts spanning midnight are calculated as continuous time
4. **Dual-date snapshot logic**: Wage/supplements/breaks use shift date; tax uses payout date
5. **Precision**: Exact minute-based hours; round each shift pay component once to 2 decimal places
6. **Job-scoped snapshots**: Each shift is matched to wage snapshots that belong to the same job; legacy (job-less) snapshots serve as fallback
7. **Job-scoped payroll day**: `payroll_day` is resolved from the shift's job first, then the default job, then `user_settings.payroll_day`

### Definitions

| Term | Definition |
|------|------------|
| **Shift** | A stored work period with date, start time, end time |
| **Virtual shift** | A computed occurrence from a recurring shift template (not persisted) |
| **Wage snapshot** | Point-in-time capture of wage, supplement, tax, and break settings — now scoped to a job |
| **Baseline snapshot** | Snapshot with `from_date = NULL`, serves as fallback within its job bucket |
| **Supplement window** | Time-of-day range when a supplement rate applies |
| **Pause window** | Exact unpaid interval clipped from wage periods before pay is calculated |
| **Payout date** | Date when wages are paid (typically month after work + payroll day) |
| **Payroll period** | The calendar month whose earnings are grouped for a payout |
| **Month grouping** | Shifts worked in month M are paid in month M+1 |
| **Payroll adjustment** | Manual payout-level bonus, retro pay, correction, or other non-shift amount included in payout totals |
| **Job** | An employer/workplace entity that groups shifts and wage snapshots; owns `payroll_day`, `half_tax_month`, `monthly_goal` |
| **Default job** | Each user has exactly one active default job; shifts without an explicit `job_id` are assigned here |
| **Legacy snapshot** | A local or historical `wage_snapshot` with `job_id = NULL`; used only as rollout fallback, primarily for the default job |

### Entry Points

**iOS month orchestration (active app):**
```swift
PayrollEngine.computeShiftsForMonth(request)
// ios/TidexApp/Services/Payroll/PayrollEngine.swift
```

**iOS per-shift calculator (active app):**
```swift
PayrollCalculator.computeShift(shift, snapshot: wageSnapshot)
// ios/TidexApp/Services/Payroll/PayrollCalculator.swift
```

**Shared TypeScript engine (Convex and the web app):**
```typescript
computeShiftsForMonth(input, year, month)
// backend/convex/lib/shared/payroll/engine.ts
computeShift(shift, settings, presetRules, snapshot, job?)
// backend/convex/lib/shared/payroll/calc.ts
```

`computeShiftsForMonth` ports `SharingComputeCore.computeShiftsInRange`. It still accepts a time zone as a fourth argument and ignores it, because no pay figure depends on a time zone (F.13). `backend/scripts/pay-engine-vectors.ts` writes rows and the port's results to `PayEngineVectors.json`, and `PayEngineVectorTests` runs the app's own code on the same rows.

The TypeScript `settings` and `job` parameters are compatibility arguments for older call sites. Payroll day, payout date, and tax snapshot selection are resolved by the caller. On iOS, `SharingComputeCore` resolves those settings. `PayrollEngine` maps the app models into that shared engine.

---

## B) Data Model and Schema Mapping

### B.1 `user_shifts` — Core Shift Data

| Column | Type | Nullable | Purpose |
|--------|------|----------|---------|
| `id` | `uuid` | No | Primary key, unique shift identifier |
| `user_id` | `uuid` | Yes | Foreign key to `auth.users` |
| `job_id` | `uuid` | No | Foreign key to `public.jobs` (NOT NULL; assigned by DB trigger when client omits it) |
| `shift_date` | `date` | No | The date of the shift (ISO: `YYYY-MM-DD`) |
| `start_time` | `text` | No | Start time in `HH:MM` format |
| `end_time` | `text` | No | End time in `HH:MM` format (supports cross-midnight) |
| `note` | `text` | Yes | Private owner-only shift note; omitted from shared payloads |
| `custom_pause_windows` | `jsonb` | Yes | Exact per-shift pause windows: `{ windows: [{ start, end }] }` |
| `custom_supplements` | `jsonb` | Yes | Shift-specific supplement overrides |
| `created_at` | `timestamptz` | Yes | Creation timestamp (default: `now()`) |
| `updated_at` | `timestamptz` | Yes | Sync timestamp |
| `revision` | `bigint` | No | Local-first sync revision |
| `deleted_at` | `timestamptz` | Yes | Soft-delete marker |

**Behavior notes:**
- When `end_time <= start_time`, shift crosses midnight (e.g., 22:00 to 06:00)
- `custom_pause_windows` is normalized before persistence; empty or fully invalid payloads become `NULL`
- `custom_supplements` when present completely replaces snapshot supplements for this shift
- Legacy clients that do not send `job_id` are automatically assigned the user's default job by a DB trigger

### B.2 `recurring_shifts` — Recurring Shift Templates

| Column | Type | Nullable | Purpose |
|--------|------|----------|---------|
| `id` | `uuid` | No | Primary key |
| `user_id` | `uuid` | No | Foreign key to `auth.users` |
| `job_id` | `uuid` | No | Foreign key to `public.jobs` (NOT NULL; all generated virtual shifts inherit this job) |
| `start_time` | `timetz` | No | Shift start time with timezone |
| `end_time` | `timetz` | No | Shift end time with timezone |
| `repeat_interval_weeks` | `smallint` | No | 0 = every week, 1 = every 2 weeks, ..., 8 = every 9 weeks |
| `selected_days` | `jsonb` | No | Anchor dates by weekday: `{ "1": "2025-01-27" }` |
| `end_condition` | `jsonb` | Yes | End rule: `{ type: "never" }`, `{ type: "months", value: N }`, `{ type: "years", value: N }`, `{ type: "end_date", date: "YYYY-MM-DD" }` |
| `exclusions` | `jsonb` | Yes | Array of ISO dates to skip |
| `date_specific_pause_windows` | `jsonb` | Yes | Per-date pause overrides: `{ "2025-01-15": { windows: [...] } }` |
| `date_specific_supplements` | `jsonb` | Yes | Per-date custom supplements: `{ "2025-01-15": { rules: [...] } }` |
| `date_specific_notes` | `jsonb` | Yes | Per-date private notes keyed by ISO date |
| `updated_at` | `timestamptz` | Yes | Sync timestamp |
| `revision` | `bigint` | No | Local-first sync revision |
| `deleted_at` | `timestamptz` | Yes | Soft-delete marker |

**Behavior notes:**
- Virtual shifts are generated at runtime, never persisted
- `selected_days` keys are weekday numbers (0=Sunday to 6=Saturday)
- Values are anchor ISO dates from which recurrence starts
- A recurring pattern and all its generated virtual shifts belong to one job; there is no per-occurrence job override
- Generated virtual shifts inherit date-specific pause windows, supplements, and notes for their occurrence date

### B.3 `wage_snapshots` — Point-in-Time Wage Settings

| Column | Type | Nullable | Default | Purpose |
|--------|------|----------|---------|---------|
| `id` | `uuid` | No | - | Primary key |
| `user_id` | `uuid` | No | - | Foreign key to `auth.users` |
| `job_id` | `uuid` | No | - | Foreign key to `public.jobs` (NOT NULL; controls which job's wage history is used) |
| `from_date` | `date` | Yes | - | Effective date (`NULL` = baseline snapshot for this job) |
| `hourly_wage` | `numeric` | No | - | Base hourly wage in the job currency |
| `wage_level` | `integer` | Yes | - | Tariff level (1-9) or `NULL` for custom wage |
| `tariff_type_id` | `text` | Yes | - | Tariff type identifier such as `hk_retail`, or `NULL` for custom wage |
| `wage_addition` | `numeric` | Yes | - | On an agreement entry with a level, `hourly_wage` minus the level's table rate in its agreement period. Never 0, and missing at the table rate. Both engines price from `hourly_wage`. A positive one shows as its own supplement once pay is set (see **Own-wage addition** below). See [agreement-wage-addition.md](agreement-wage-addition.md) |
| `supplements` | `jsonb` | No | `{ "rules": [] }` | Object containing an array of `SupplementRule` objects |
| `tax_enabled` | `boolean` | Yes | `false` | Whether tax deduction is enabled |
| `tax_percentage` | `numeric` | Yes | `0` | Tax percentage (0-100) |
| `break_enabled` | `boolean` | Yes | `true` | Whether break deduction is enabled |
| `break_method` | `text` | Yes | `'proportional'` | One of: `proportional`, `base_only`, `end_of_shift`, `fixed_offset`, `none` |
| `break_threshold_hours` | `numeric` | Yes | `5.5` | Hours before break applies |
| `break_deduction_minutes` | `integer` | Yes | `30` | Break duration in minutes |
| `break_offset_minutes` | `integer` | Yes | - | Minutes after shift start when a `fixed_offset` break begins (0-1440). The server clears it for other methods. |
| `created_at` | `timestamptz` | Yes | - | Creation timestamp |
| `updated_at` | `timestamptz` | Yes | - | Sync timestamp |
| `revision` | `bigint` | No | `1` | Local-first sync revision |
| `deleted_at` | `timestamptz` | Yes | `NULL` | Soft-delete marker |

**Unique constraints (updated for multi-job):**
- `UNIQUE (user_id, job_id) WHERE from_date IS NULL AND deleted_at IS NULL` — one baseline per (user, job)
- `UNIQUE (user_id, job_id, from_date) WHERE from_date IS NOT NULL AND deleted_at IS NULL` — one snapshot per (user, job, date)

**Behavior notes:**
- Snapshots are **job-scoped**: each bucket belongs to a specific `job_id`
- Only one baseline snapshot (`from_date = NULL`) allowed per (user, job) pair
- The live database backfilled snapshots to non-null `job_id`; `job_id = NULL` remains supported only as a rollout/local compatibility fallback
- **Snapshot selection uses TWO different dates:**
  - **Wage, supplements, break settings**: Selected based on **shift date** (the date the shift is worked)
  - **Tax settings only**: Selected based on **payout date** (shift month + 1, on job's payroll day)
- For a target date D inside a selected snapshot scope: choose the latest snapshot where `from_date <= D`; if none exists, use that scope's `from_date = NULL` baseline
- The active iOS payroll engine first chooses a scope: explicit job bucket when present → default-job bucket when present → legacy nil-job rows → all loaded snapshots. Once a non-empty scope is chosen, no later fallback bucket is searched for that target date.
- The reference TypeScript resolver below is bucket based: job-specific dated → legacy dated → job-specific baseline → legacy baseline → any baseline
- In the iOS local repository, nil-job snapshots are only included for the selected default job; non-default job reads do not borrow legacy nil-job snapshots
- The app expects `supplements` to decode as `{ rules: [...] }`

### B.4 `user_settings` — User Preferences

| Column | Type | Nullable | Default | Purpose |
|--------|------|----------|---------|---------|
| `user_id` | `uuid` | No | - | Primary key, FK to `auth.users` |
| `payroll_day` | `integer` | Yes | `15` | Day of month (1-31) when payroll is received |
| `half_tax_month` | `integer` | Yes | - | Month (11 or 12) for half-tax; `NULL` = disabled |
| `monthly_goal` | `integer` | Yes | `20000` | Monthly earnings goal in the active/default job currency |
| `monthly_goals_by_month` | `jsonb` | No | `{}` | Sparse `YYYY-MM` monthly goal overrides |
| `default_shifts_view` | `varchar(10)` | Yes | `'calendar'` | UI preference: `list` or `calendar` |
| `show_dashboard_clock_buttons` | `boolean` | No | `true` | Whether dashboard clock controls are visible |
| `default_startup_tab` | `text` | No | `'home'` | App tab opened at launch |
| `currency` | `text` | Yes | `'kr'` | Currency display symbol |
| `theme` | `text` | No | `'dark'` | UI theme preference (`light`, `dark`, `system`) |
| `profile_picture_url` | `text` | Yes | - | User's profile picture URL |
| `created_at` | `timestamptz` | Yes | `now()` | Creation timestamp |
| `updated_at` | `timestamptz` | No | `now()` | Last update timestamp |
| `last_active` | `timestamptz` | Yes | `now()` | Last activity timestamp |

**Behavior notes:**
- Wage settings have been moved to `wage_snapshots` (historical accuracy)
- `payroll_day`, `half_tax_month`, `monthly_goal` are now primarily owned by the `jobs` table; `user_settings` keeps mirrored copies for legacy client compatibility during the transition window
- DB triggers keep `user_settings` and the default job in sync in both directions
- `payroll_day` is used to calculate payout dates for snapshot selection; resolution order: shift job's `payroll_day` → default job's `payroll_day` → `user_settings.payroll_day` → app fallback (`1`)
- `half_tax_month` applies to payout month, not worked month

### B.4.5 `jobs` — Employer/Workplace Entities

Each user has one or more jobs. New table added in the multi-job rollout.

| Column | Type | Nullable | Default | Purpose |
|--------|------|----------|---------|---------|
| `id` | `uuid` | No | `gen_random_uuid()` | Primary key |
| `user_id` | `uuid` | No | - | Foreign key to `auth.users` (ON DELETE CASCADE) |
| `name` | `text` | No | - | Display name (1-100 chars) |
| `color` | `text` | Yes | `NULL` | Hex color string (`#RRGGBB`) or NULL |
| `is_default` | `boolean` | No | `false` | Exactly one active default per user |
| `sort_order` | `smallint` | No | `0` | Display ordering |
| `payroll_day` | `integer` | Yes | `15` | Day of month (1-31) payroll is received for this job |
| `payday_history` | `json` | Yes | `NULL` | Earlier paydays, `[{until, payroll_day}]` sorted by `until`. A monthly pay window ending on or before `until` was paid on that `payroll_day`; later windows use `payroll_day` |
| `half_tax_month` | `integer` | Yes | `NULL` | Month (11 or 12) for half-tax; `NULL` = disabled |
| `monthly_goal` | `integer` | Yes | `20000` | Monthly earnings goal for this job |
| `currency` | `text` | No | `'kr'` | Immutable display currency for this job |
| `archived_at` | `timestamptz` | Yes | `NULL` | Set when archived; hides from Add Shift pickers |
| `deleted_at` | `timestamptz` | Yes | `NULL` | Soft-delete; retained for historical data |
| `created_at` | `timestamptz` | No | `now()` | Creation timestamp |
| `updated_at` | `timestamptz` | No | `now()` | Last update timestamp (maintained by trigger) |
| `revision` | `bigint` | No | `1` | Incremented on each update (for sync) |

**Unique constraints:**
- `UNIQUE (user_id) WHERE is_default = true AND deleted_at IS NULL AND archived_at IS NULL` — one active default per user

**Behavior notes:**
- Every user gets a default job ("Jobb") created automatically on sign-up
- A default job cannot be deleted; the user must designate another job as default first
- Archived jobs (`archived_at IS NOT NULL`) remain visible in historical shift views but are excluded from Add Shift pickers
- Soft-deleted jobs (`deleted_at IS NOT NULL`) are excluded from all active queries
- `payroll_day` resolution for payout date: shift job value → default job value → `user_settings.payroll_day` → `1`
- `PayoutSchedule` and `backend/convex/lib/mcp/payPeriod.ts` pick each monthly window's payday from `payday_history` by the window's last day. A month where the payday moved can pay two windows or none
- Job `currency` is captured at job creation and used for dashboard grouping, payout variants, and mixed-currency breakdowns

### B.4.6 `payroll_adjustments` — Manual Payout Corrections

Payroll adjustments are payout-level amounts that are not tied to a single shift. They cover retro pay, bonuses, corrections, and other additions that should appear on a payroll card without changing shift hours or shift-level wage periods.

| Column | Type | Nullable | Default | Purpose |
|--------|------|----------|---------|---------|
| `id` | `uuid` | No | `gen_random_uuid()` | Primary key |
| `user_id` | `uuid` | No | - | Foreign key to `auth.users` |
| `job_id` | `uuid` | Yes | `NULL` | Optional job scope; `NULL` resolves to the default job for display and tax lookup |
| `amount` | `numeric` | No | - | Adjustment amount in the row currency |
| `currency` | `text` | No | `'kr'` | Display currency |
| `category` | `text` | No | - | One of: `retro_pay`, `bonus`, `correction`, `other` |
| `tax_treatment` | `text` | No | `gross_taxable` | One of: `gross_taxable`, `net_manual`, `excluded_from_tax_estimate` |
| `description` | `text` | No | - | Short user-visible explanation |
| `note` | `text` | Yes | `NULL` | Private user note |
| `curated_note` | `text` | Yes | `NULL` | Optional curated CTA text |
| `curated_description` | `text` | Yes | `NULL` | Optional longer curated explanation shown after tapping the CTA |
| `curated_link` | `text` | Yes | `NULL` | Optional source link for the curated explanation |
| `curated_link_title` | `text` | Yes | `NULL` | Optional user-visible title for the curated source link |
| `earned_from_date` | `date` | Yes | `NULL` | Optional earned-period start |
| `earned_to_date` | `date` | Yes | `NULL` | Optional earned-period end |
| `payout_date` | `date` | No | - | Payroll date whose totals include this adjustment |
| `created_at` | `timestamptz` | No | `now()` | Creation timestamp |
| `updated_at` | `timestamptz` | No | `now()` | Sync timestamp |
| `revision` | `bigint` | No | `1` | Local-first sync revision |
| `deleted_at` | `timestamptz` | Yes | `NULL` | Soft-delete marker |

**Behavior notes:**
- Explicit `job_id` values must belong to the same active, non-deleted, non-archived user-owned job
- Adjustments are filtered by `payout_date`; they are not allocated back into shift periods
- `gross_taxable` adjustments use payout-date tax settings for their job and the same half-tax rule as shifts
- `net_manual` and `excluded_from_tax_estimate` contribute their amount to both gross and net totals without estimated tax

### B.5 JSONB Structure: `SupplementRule`

Used in `wage_snapshots.supplements` and `user_shifts.custom_supplements`:

```typescript
type SupplementRule = {
  days: number[];    // 1-7 (1=Monday, 7=Sunday)
  from: string;      // "HH:MM" (inclusive)
  to: string;        // "HH:MM" (exclusive)
  rate?: number;     // Fixed amount per hour in the job currency (mutually exclusive with percent)
  percent?: number;  // Percentage of base rate (mutually exclusive with rate)
  origin?: "local";  // A rule the user added on top of an agreement
};
```

`origin` doesn't change pay. It keeps a user's own rules apart from the agreement's, so the editors, `set_pay` and tariff correction proposals replace only the agreement's rules when its level or version changes. A shift's own copy of the rules never carries it. A snapshot with a local rule or a `fixed_offset` break needs payroll revision `2026-12`. The server holds such a snapshot back from an older app's sync, refuses its writes that carry one or touch a job that has one, and a friend on an older app sees a proportional break with earnings hidden (`backend/convex/lib/payrollCompatibility.ts`).

**Example rules:**
```json
[
  { "days": [1,2,3,4,5], "from": "18:00", "to": "21:00", "rate": 22 },
  { "days": [6], "from": "13:00", "to": "24:00", "rate": 110 },
  { "days": [7], "from": "00:00", "to": "24:00", "rate": 115 }
]
```

### B.6 Preset Supplement Rules (Tariff Default)

From `PayrollCalculator.presetSupplementRules` and `backend/convex/lib/shared/payroll/presets.ts`:

```typescript
const PRESET_SUPPLEMENT_RULES = [
  { days: [1,2,3,4,5], from: "18:00", to: "21:00", rate: 22 },   // Weekday evening
  { days: [1,2,3,4,5], from: "21:00", to: "24:00", rate: 45 },   // Weekday late night
  { days: [6], from: "13:00", to: "15:00", rate: 45 },           // Saturday afternoon
  { days: [6], from: "15:00", to: "18:00", rate: 55 },           // Saturday late afternoon
  { days: [6], from: "18:00", to: "24:00", rate: 110 },          // Saturday evening
  { days: [7], from: "00:00", to: "24:00", rate: 115 },          // Sunday all day
];
```

### B.7 Preset Wage Rates (Tariff Levels)

From `PayrollCalculator.presetWageRates` and `backend/convex/lib/shared/payroll/calc.ts`:

| Level | Rate (NOK/hour) |
|-------|-----------------|
| -1 | 129.91 |
| -2 | 132.90 |
| 1 | 184.54 |
| 2 | 185.38 |
| 3 | 187.46 |
| 4 | 193.05 |
| 5 | 210.81 |
| 6 | 256.14 |

---

## C) Active App Values Map

The active product surfaces are the native iOS app and the web app in `web/`. This section maps the iOS views. The web app computes pay through `@payroll` (`computeShiftsForMonth` in `web/src/features/home/data.ts`). The historical Next.js app components (`components/app/TotalCard.tsx`, `NextPayrollCard`, `ShiftCard`, DAL cache tags, and SSR prefetch windows) are retired and are not part of the live payroll behavior.

### C.1 Dashboard Total Card

**Location:** `ios/TidexApp/Features/Dashboard/Components/TotalCard.swift`

**Purpose:** Displays the selected month's shift-derived earnings and projection for the primary currency bucket.

| Displayed Field | Source | Formula |
|-----------------|--------|---------|
| Main amount | `DashboardData.displayTotal` / projected total | Shift totals after conflict exclusion; net when tax is enabled, otherwise gross |
| Earned to date | Completed shift totals | Completed shifts are determined by `Date.hasShiftEnded(...)` |
| Before-tax amount | Gross total | Sum of included `shift.grossPay` |
| Shift count | Dashboard month shifts | Count of included visible shifts |
| Mixed-currency indicator | `JobCurrencyAggregateResolver` | Shown when the selected month has positive gross in more than one job currency |

Monthly totals remain shift-only. Payroll adjustments are shown in payout cards and details sheets so non-shift money does not distort hours, average hourly rate, or projection math.

### C.2 Payroll Card and Details Sheet

**Locations:**
- `ios/TidexApp/Features/Dashboard/Components/PayrollCard.swift`
- `ios/TidexApp/Features/Dashboard/Components/PayrollDetailsSheet.swift`

**Purpose:** Displays a payout date, payout gross/net/tax, shift breakdown, break/pause deductions, and payroll adjustments for the payout month.

| Displayed Field | Source | Formula |
|-----------------|--------|---------|
| Payout date | Job `payroll_day` + visible payout month | `adjustPayrollDate(...)` for display/countdown only |
| Shift gross | Previous earnings month shifts | Sum of included shift `grossPay` |
| Shift net | Previous earnings month shifts | Per-shift gross less payout-date tax with half-tax applied when configured |
| Adjustment gross/net | `payroll_adjustments` by `payout_date` | `PayrollAdjustmentCalculator.totals(...)` |
| Total payout | Shift totals + adjustment totals | Gross/net shown in the job/currency variant |
| Break details | `ShiftComputed.breakAudit` | Shows automatic break or exact pause-window deductions |

### C.3 Shift Cards and Shift Details

**Representative locations:**
- `ios/TidexApp/Features/Dashboard/Components/FeaturedShiftCard.swift`
- `ios/TidexApp/Features/Schedule/Components/ShiftDetailsSheet.swift`
- `ios/TidexApp/Shared/Components/EarningsBreakdownCard.swift`

| Displayed Field | Source | Formula |
|-----------------|--------|---------|
| Paid hours | `shift.computed.paidHours` | Raw duration minus exact pause windows or automatic break |
| Display amount | `ShiftWithComputations` tax settings | Net when tax is enabled, otherwise gross |
| Breakdown | `basePay`, `supplementPay`, `breakAudit` | Base + supplements, plus pre/post deduction details |
| Supplement rows | `WagePeriod.supplements` | One row per supplement, never the sum of overlapping ones (see below) |
| Conflict state | `ConflictExclusion` | Higher-gross overlaps are visible but excluded from totals |

**Supplement rows.** Each period lists its supplement parts: one per stacking group with a rate above 0, sorted by group, and on an overtime period the premium first, then the supplements the agreement keeps on top. `supplementRate` is their sum, added in that order, so pay never reads the parts. A row is one part over adjacent minutes at one rate: a part continues its row while the next period pays the same group at the same rate, and parts that overlap get rows of their own. Overtime rows show the premium alone, and the kept supplements show with the other supplements. A break deduction lists what it took from each row. Periods from older shared data have no parts and show their whole supplement as one row. `SupplementSegment.grouped` (Swift) and `groupedSupplementSegments` (`@payroll`) build the rows, and the pay engine vectors compare them. A row's times count minutes from the shift day's midnight: an end on a midnight reads 24:00 of the day it closes, and a later day gets a superscript offset, as in «22:00 – 01:00⁺¹» (`SupplementSegment.formatTime`, `supplementSegmentTimeRange`).

**Own-wage addition.** After overtime, the range engine moves a positive `wage_addition` out of the base rate: every period whose base rate is above it gets `baseRate − addition` (rounded to cents) and a supplement part in group `wage-addition` at the addition's rate. Overtime premiums, percentage supplements and break deductions have already read the whole wage, so gross never changes. `basePay` is recomputed from the periods and `supplementPay` is gross minus it. An addition of 0 or below stays in the base. The row is labelled «Fast tillegg» without times and listed first; the payout sheet sums it into one row per rate across shifts. `withWageAdditionPart` (`@payroll`) and `SharingComputeCore.withWageAdditionPart` (Swift) do the split.

### C.4 Stats Views

**Location:** `ios/TidexApp/Features/Stats/`

| Metric | Formula |
|--------|---------|
| Total earnings | Sum of included shift gross/net for the selected range |
| Total hours | Sum of included `paidHours` |
| Average per shift | `totalEarnings / shiftCount` |
| Average hourly rate | `totalEarnings / totalHours` |
| Month-over-month % | `(current - previous) / previous * 100`, scoped to the primary currency bucket when mixed currencies exist |

---

## D) Shift Acquisition Pipeline

### D.1 Canonical Shift Object: `ShiftWithComputations`

Mirrors `ios/TidexApp/Models/*` and `backend/convex/lib/shared/payroll/types.ts`:

```typescript
// ShiftRow now includes job_id
type ShiftRow = {
  id: string;
  user_id: string;
  job_id?: string | null;   // Set to default job if omitted by legacy clients
  shift_date: string;
  start_time: string;
  end_time: string;
  hourly_wage_snapshot?: number | null;
  supplement_rules_snapshot?: { rules: SupplementRule[] } | null;
  custom_pause_windows?: { windows: PauseWindow[] } | null;
  custom_supplements?: CustomSupplementsData | null;
  recurring_id?: string;
  recurring_anchor_weekday?: number;
};

// WageSnapshot now includes job_id
type WageSnapshot = {
  id: string;
  user_id: string;
  job_id?: string | null;   // NULL for legacy/migrated snapshots (fallback bucket)
  from_date: string | null;
  hourly_wage: number;
  wage_level: number | null;
  tariff_type_id: string | null;
  supplements: { rules: SupplementRule[] };
  tax_enabled: boolean;
  tax_percentage: number;
  break_enabled: boolean;
  break_method: BreakMethod;
  break_threshold_hours: number;
  break_deduction_minutes: number;
  created_at?: string;
};

// New Job type
type Job = {
  id: string;
  user_id: string;
  name: string;
  color?: string | null;
  is_default: boolean;
  sort_order: number;
  payroll_day?: number | null;
  half_tax_month?: number | null;
  monthly_goal?: number | null;
  archived_at?: string | null;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
};

// ShiftData now includes jobs array
type ShiftData = {
  shifts: readonly ShiftWithComputations[];
  defaultView: string;
  settings: UserSettings;
  jobs: readonly Job[];            // All active (non-deleted) jobs for the user
  aggregates: ShiftsAggregates;
  payoutTaxSettings: PayoutTaxSettings;
  currentPayoutTaxSettings: PayoutTaxSettings;
  breakDeductionEnabled: boolean;
};

type ShiftWithComputations = ShiftRow & {
  computed: ShiftComputed;
  tax_enabled?: boolean;
  tax_percentage?: number;
};

type ShiftComputed = {
  id: string;
  durationHours: number;      // Raw duration before break
  paidHours: number;          // Duration after break deduction
  basePay: number;            // Job currency from base rate
  supplementPay: number;      // Job currency from supplements
  gross: number;              // basePay + supplementPay
  wagePeriods: WagePeriod[];  // After break deduction
  originalWagePeriods: WagePeriod[];  // Before break deduction
  breakAudit: BreakAudit;     // Deduction details
};

type WagePeriod = {
  fromMin: number;      // Minutes from midnight (shift-relative)
  toMin: number;        // Minutes from midnight (exclusive)
  baseRate: number;     // Job currency per hour
  supplementRate: number;  // Job currency per hour supplement
  totalRate: number;    // baseRate + supplementRate
  isOvertime?: boolean;
  supplements?: SupplementPart[];  // The parts of supplementRate, for display
};

// One stacking group's winning rate ("" for rules without a group), or the overtime premium.
type SupplementPart = { group: string; rate: number; overtime?: true };

type BreakAudit = {
  method: BreakMethod;
  thresholdHours: number;
  deductedHours: number;
  source: "none" | "automatic_break" | "custom_pause_windows";
  appliedPauseWindows?: PauseWindow[];
  notes?: string[];
};
```

### D.2 Pipeline Steps

#### Step 1: Load Stored Shifts, Recurring Shifts, Jobs, and Snapshots

The iOS app reads payroll input from its local SwiftData repositories (`ShiftsRepository`, `RecurringShiftsRepository`, `JobsRepository`, `SnapshotsRepository`) through `MonthlyPayrollReadService`. Sync fills those stores by paging the Convex query `sync:pull` per table (`jobs`, `user_shifts`, `recurring_shifts` and `wage_snapshots`), and `sync:revisions` tells it when to pull. The web app skips the local store and subscribes to the Convex list queries in `web/src/data/reads.ts`.

```typescript
// Web read path. Each query returns the viewer's own non-deleted rows.
const shifts = useQuery(api.userShifts.list, args);               // useShifts
const recurringShifts = useQuery(api.recurringShifts.list, args); // useRecurringShifts
const jobs = useQuery(api.jobs.list, args);                       // useJobs
const allSnapshots = useQuery(api.wageSnapshots.list, args);      // useWageSnapshots
```

**Jobs post-processing:**
```typescript
const jobsById = new Map(jobs.map(j => [j.id, j]));
const defaultJob = jobs.find(j => j.is_default && j.archived_at == null)
                ?? jobs.find(j => j.is_default)
                ?? jobs[0]
                ?? null;
```

**Payroll day resolution:**
```typescript
const payrollDayForJob = (targetJobId?: string | null): number =>
  jobsById.get(targetJobId ?? "")?.payroll_day
  ?? defaultJob?.payroll_day
  ?? userSettings?.payroll_day
  ?? 1;  // hard fallback
```

#### Step 2: Build Snapshot Buckets

Snapshots are grouped into buckets keyed by `job_id` (or `"__legacy__"` for `job_id = NULL`):

```typescript
const buildSnapshotBuckets = (snapshots: WageSnapshot[]) => {
  const map = new Map<string, { dated: WageSnapshot[]; baseline: WageSnapshot | null }>();

  for (const snapshot of snapshots) {
    const key = snapshot.job_id ?? "__legacy__";
    const bucket = map.get(key) ?? { dated: [], baseline: null };

    if (snapshot.from_date === null) {
      bucket.baseline = snapshot;
    } else {
      bucket.dated.push(snapshot);
    }
    map.set(key, bucket);
  }

  for (const bucket of map.values()) {
    bucket.dated.sort((a, b) => b.from_date.localeCompare(a.from_date));
  }

  return map;
};
```

**Reference TypeScript snapshot resolution with job-scoped fallback chain:**
```typescript
const resolveSnapshotForDate = (buckets, snapshots, date, jobId?) => {
  const preferredKeys = [jobId ?? "__legacy__", "__legacy__"];

  // Try dated snapshots first
  for (const key of preferredKeys) {
    const dated = buckets.get(key)?.dated.find(s => s.from_date <= date);
    if (dated) return dated;
  }

  // Then baselines
  for (const key of preferredKeys) {
    const baseline = buckets.get(key)?.baseline;
    if (baseline) return baseline;
  }

  return snapshots.find(s => s.from_date === null) ?? null;
};
```

**Active iOS snapshot scope selection:**
```swift
let effectiveJobId = shift.job_id ?? defaultJobId
let scopedSnapshots = snapshotsForJob(
  jobId: effectiveJobId,
  allSnapshots: allSnapshots,
  snapshotsByJobId: snapshotsByJobId,
  legacyNilJobSnapshots: legacyNilJobSnapshots,
  defaultJobId: defaultJobId
)

let wageSnapshot = SnapshotsService.snapshotForDate(shift.shift_date, from: scopedSnapshots)
let taxSnapshot = SnapshotsService.snapshotForDate(payoutDate, from: scopedSnapshots)
```

Swift scope fallback is explicit job bucket when present, then default-job bucket when present, then legacy nil-job rows, then all loaded snapshots. `SnapshotsService.snapshotForDate` searches only the chosen scope: latest dated snapshot first, then that scope's baseline.

#### Step 3: Generate Virtual Shifts

For each recurring shift template and each month in range:

```typescript
function generateVirtualShiftsForMonth(
  yearMonth: { year: number; month: number },
  draft: RecurringDraft
): RecurringVirtualShift[]
```

**Algorithm:**
1. For each selected weekday anchor in `selected_days`:
   a. Find first occurrence of that weekday in target month
   b. Check if date is on/after anchor date
   c. Check if date is in phase with anchor (`isInPhase`)
   d. Check if within end window (if end condition exists)
   e. Check if not in exclusions list
   f. If all pass, add to virtual shifts, inheriting the recurring shift's `job_id`, date-specific pause windows, date-specific supplements, and date-specific notes
   g. Advance by 7 days and repeat

**Phase check formula:**
```typescript
function isInPhase(dateISO, anchorISO, interval) {
  if (interval === 0) return true; // Every week

  const daysDiff = (date - anchor) / (24 * 60 * 60 * 1000);
  const weeksDiff = Math.floor(daysDiff / 7);

  // interval 1 = every 2 weeks, interval 2 = every 3 weeks
  return weeksDiff % (interval + 1) === 0;
}
```

#### Step 4: Compute Stored Shifts (job-scoped snapshot lookup)

```typescript
for (const shift of shifts) {
  const shiftJobId = shift.job_id ?? defaultJobId;

  // Wage/supplement/break snapshot: use shift date, job-scoped
  const snapshot = resolveSnapshotForDate(snapshotBuckets, snapshots, shift.shift_date, shiftJobId);

  // Tax snapshot: use payout date for THIS shift's job
  const payoutDate = calculatePayoutDate(shift.shift_date, payrollDayForJob(shiftJobId));
  const taxSnapshot = resolveSnapshotForDate(snapshotBuckets, snapshots, payoutDate, shiftJobId);

  const computed = computeShift(
    shift, userSettings, PRESET_SUPPLEMENT_RULES, snapshot,
    shiftJobId ? jobsById.get(shiftJobId) ?? null : null
  );

  result.push({
    ...shift,
    job_id: shiftJobId,
    computed,
    tax_enabled: taxSnapshot?.tax_enabled ?? false,
    tax_percentage: taxSnapshot?.tax_percentage ?? 0,
  });
}
```

#### Step 5: Compute Virtual Shifts (same job-scoped logic)

Virtual shifts inherit `job_id` from their parent recurring shift template. Snapshot lookup and payroll day resolution follow identical logic to Step 4.

#### Step 6: Sort and Aggregate

```typescript
const allShifts = [...storedShifts, ...virtualShifts]
  .sort((a, b) => a.shift_date.localeCompare(b.shift_date));

const aggregates = allShifts.reduce(
  (acc, shift) => ({
    totalHours: acc.totalHours + shift.computed.paidHours,
    totalEarnings: acc.totalEarnings + shift.computed.gross,
  }),
  { totalHours: 0, totalEarnings: 0 }
);
```

### D.3 Date-Range Inclusion Rules

- Boundaries are **inclusive** on both ends
- Query: `shift_date >= startDate AND shift_date <= endDate`
- For overnight shifts: The shift belongs to the **start date**
  - A shift from 22:00 to 06:00 on 2025-01-15 is queried by `shift_date = 2025-01-15`

### D.4 Cross-Midnight Handling

**Detection:**
```typescript
const isCrossMidnight = endTime <= startTime;
```

**Treatment in calculation:**
```typescript
let start = clockMinutes(startHHMM); // e.g., 22:00 = 1320
let end = clockMinutes(endHHMM);     // e.g., 06:00 = 360
if (end <= start) {
  end += 24 * 60;             // 360 + 1440 = 1800
}
// Duration: 1800 - 1320 = 480 minutes = 8 hours
```

**Supplement matching for cross-midnight:**
- A rule's weekdays identify the days on which its window starts.
- Build windows for the previous, current and next day, including overnight rules carried from yesterday.
- Example: a Saturday 20:00-02:00 shift receives Saturday evening supplements until midnight and Sunday supplements after midnight. When windows overlap, only the highest rate applies.
- The shift-specific editor clips these windows to the occurrence before saving overrides, preserving the weekday-specific amounts.

### D.5 Virtual Shift Identity

Virtual shifts have synthetic IDs:
```typescript
const id = `virtual-${recurringId}-${shiftDate}`;
// Example: "virtual-abc123-2025-01-15"
```

This ensures stable identity for React keys and conflict detection.

---

## E) Wage Snapshot Selection and Payout Date Logic

### E.1 Payout Date Calculation

Implemented in `PayrollEngine.calculatePayoutDate(...)`:

```typescript
function calculatePayoutDate(
  earningsYear: number,
  earningsMonth: number, // 1-12
  payrollDay: number
): string {
  // Payout month is earnings month + 1
  let payoutYear = earningsYear;
  let payoutMonth = earningsMonth + 1;

  if (payoutMonth > 12) {
    payoutMonth = 1;
    payoutYear += 1;
  }

  // Handle edge case: payroll_day exceeds days in payout month
  const daysInPayoutMonth = new Date(payoutYear, payoutMonth, 0).getDate();
  const effectivePayrollDay = Math.min(payrollDay, daysInPayoutMonth);

  return `${payoutYear}-${padZero(payoutMonth)}-${padZero(effectivePayrollDay)}`;
}
```

**Example:**
- Shift on 2025-01-15, payroll day = 20
- Earnings month = January (1)
- Payout month = February (2)
- Payout date = 2025-02-20

### E.2 Payout Date Adjustment for Holidays

Implemented for display/countdown UX in `ios/TidexApp/Shared/Utilities/PayrollDateAdjuster.swift` and the marketing docs helper:

```typescript
function adjustPayrollDate(
  payrollDay: number,
  month: number,      // 0-11 (JavaScript Date format)
  year: number,
  locale: Locale = 'no'
): Date {
  let date = new Date(year, month, payrollDay);

  // Move backward until valid payroll day found (max 10 iterations)
  while (isInvalidPayrollDay(date, locale)) {
    date.setDate(date.getDate() - 1);
  }

  return date;
}

function isInvalidPayrollDay(date: Date, locale: Locale): boolean {
  return isWeekend(date) || isMonday(date) || isPublicHoliday(date, locale);
}
```

**Valid payroll days:** Tuesday, Wednesday, Thursday, Friday (excluding holidays)

**Norwegian holidays:** Fixed and Easter-based Norwegian public holidays are excluded.
- Fixed: New Year's Day, Labour Day (May 1), Constitution Day (May 17), Christmas Day, Boxing Day
- Moveable (Easter-based): Maundy Thursday, Good Friday, Easter Sunday, Easter Monday, Ascension Day, Whit Sunday, Whit Monday

### E.3 Snapshot Selection Algorithm (Job-Scoped)

**IMPORTANT: Two different lookups are performed for each shift, both are job-scoped:**

1. **Wage/Supplement/Break Snapshot**: Looked up by **shift date** + **shift's job_id**
2. **Tax Snapshot**: Looked up by **payout date** + **shift's job_id** (payout date uses the job's payroll day)

**Active iOS scope chain for each lookup:**

```
1. Explicit shift job bucket, when that bucket has any snapshots
2. Default-job bucket, when present and the explicit job has no snapshots
3. Legacy nil-job snapshot rows
4. All loaded snapshots
5. null (calculation uses defaults)
```

Within the selected scope, `SnapshotsService.snapshotForDate` chooses the latest dated snapshot where `from_date <= targetDate`, then the scope baseline (`from_date = NULL`). It does not continue to the next fallback scope after choosing a non-empty scope.

**Reference TypeScript fallback chain:**

```
1. Job-specific bucket → dated snapshot where from_date <= targetDate
2. Legacy bucket ("__legacy__") → dated snapshot where from_date <= targetDate
3. Job-specific bucket → baseline snapshot (from_date = NULL)
4. Legacy bucket ("__legacy__") → baseline snapshot
5. Any snapshot with from_date = NULL
6. null (calculation uses defaults)
```

These chains preserve rollout compatibility for snapshots created before the multi-job backfill (`job_id = NULL`) while keeping the active iOS app job-scoped for normal local-first reads.

**Lookup algorithm** (linear scan within pre-sorted bucket, O(n) per shift):

```typescript
const resolveSnapshotForDate = (
  buckets: Map<string, SnapshotBucket>,
  snapshots: WageSnapshot[],
  date: string,
  jobId?: string | null
): WageSnapshot | null => {
  const preferredKeys = [jobId ?? "__legacy__", "__legacy__"];

  // Try dated snapshots first (bucket is sorted DESC by from_date)
  for (const key of preferredKeys) {
    const dated = buckets.get(key)?.dated.find(s => s.from_date <= date);
    if (dated) return dated;
  }

  // Then baselines
  for (const key of preferredKeys) {
    const baseline = buckets.get(key)?.baseline ?? null;
    if (baseline) return baseline;
  }

  return snapshots.find(s => s.from_date === null) ?? null;
};
```

**Selection rules:**
1. Select the job-specific snapshot scope for the runtime path (active Swift scope chain or reference TypeScript bucket chain)
2. Find the latest dated snapshot in that scope where `from_date <= targetDate`
3. If none, use that scope's baseline snapshot (`from_date = NULL`)
4. If still none after the runtime path's fallback scopes are exhausted, return null (calculation uses defaults)

**Inclusive from_date:** A snapshot with `from_date = 2025-02-01` applies to target dates >= 2025-02-01

**Example:**
- Shift on 2025-01-15, job's payroll day = 20
- Wage snapshot lookup: `targetDate = 2025-01-15`, `jobId = job-uuid` (shift date)
- Tax snapshot lookup: `targetDate = 2025-02-20` (payout date)

### E.4 Multiple Snapshots Same Date

If multiple snapshots have the same `from_date` for the same `(user_id, job_id)`, behavior is undefined in the in-memory resolver, but the database constraint prevents it. The unique index `idx_wage_snapshots_unique_date` enforces one dated snapshot per `(user_id, job_id, from_date)` and `idx_wage_snapshots_baseline` enforces one baseline per `(user_id, job_id)`.

---

## F) Pay Calculation Engine (Math Spec)

### F.1 Precision Constants

```typescript
// Keep hours unrounded throughout calculation and aggregation.
const CURRENCY_PRECISION = 100;       // 2 decimal places (cents)
```

### F.2 Time Conversion

`clockMinutes` in `periods.ts` and `WagePeriodBuilder.clockMinutes` in the app turn a clock time into minutes from midnight. Both engines use it for a shift's start and end, pause windows, supplement rule times, `shiftStartBefore` and overtime rule times.

- A time is one or two hour digits, a colon and exactly two minute digits. The engine ignores what follows them, such as seconds or a UTC offset. "09:00", "9:00", "09:00:00" and "09:00:00+01" are all 540.
- "24:00" is 1440 and the latest time. "24:30", "25:00" and "09:60" are no times.
- Anything else is no time, such as "7:5", "0900", " 09:00" or "09:000".
- A shift whose start or end is no time has no periods and pays nothing. The engine drops such a pause window, skips such a supplement rule, and ignores an overtime config that has such a rule time (F.13).
- The occurrences of a recurring shift carry the hour and minute text alone, "17:00" for a stored "17:00:00+00".

Before version 3.8 the engines disagreed on some of these. The app read "7:5" as 07:05 and read no time with seconds. The TypeScript port needed two hour digits in pause windows and overtime rules.

Conflict detection (G.6) has its own, looser reading. It takes the first two whole numbers between the colons, and 00:00 when it finds fewer.

### F.3 Duration Calculation

```typescript
let start = clockMinutes(startTime);  // e.g., 540
let end = clockMinutes(endTime);      // e.g., 1050

// Handle cross-midnight
if (end <= start) {
  end += 24 * 60; // Add 1440 minutes (24 hours)
}

const totalMinutes = end - start;
const durationHours = totalMinutes / 60;
```

### F.4 Weekday Calculation

```typescript
const WEEKDAYS = [7, 1, 2, 3, 4, 5, 6]; // JS getDay(): 0=Sun → 7, then 1..6 Mon..Sat

const date = new Date(shiftDate + "T00:00:00Z");
const weekday = WEEKDAYS[date.getUTCDay()]; // 1-7 (Mon-Sun)
```

### F.5 Base Rate Resolution

```typescript
function resolveBaseRate(shift: ShiftRow, snapshot: WageSnapshot | null): number {
  // Priority 1: New snapshot system
  if (snapshot?.hourly_wage && snapshot.hourly_wage > 0) {
    return snapshot.hourly_wage;
  }

  // Priority 2: Legacy per-shift snapshot (backward compatibility)
  if (shift.hourly_wage_snapshot && shift.hourly_wage_snapshot > 0) {
    return shift.hourly_wage_snapshot;
  }

  // Priority 3: Fallback to tariff level 1
  return PRESET_WAGE_RATES["1"]; // 184.54
}
```

### F.6 Supplement Rules Resolution

```typescript
function resolveSupplementRules(
  predefinedRules: SupplementRule[],
  customSupplements: CustomSupplementsData | null
): SupplementRule[] {
  // Custom supplements completely replace predefined rules
  if (customSupplements) {
    if (customSupplements.rules.length === 0) return []; // explicitly no supplements
    return customSupplements.rules.map(rule => ({
      ...rule,
      days: [1, 2, 3, 4, 5, 6, 7], // Shift-specific clock windows also apply after midnight
    }));
  }

  return predefinedRules;
}
```

### F.7 Wage Periods Construction

Implemented in `ios/Shared/WagePeriodBuilder.swift` and `backend/convex/lib/shared/payroll/periods.ts`.

1. Times are minutes from midnight of the shift date. An end at or before the start adds 24 hours.
2. A rule applies on the weekdays in `days` (1 is Monday). The builder tries each rule from the day before, the shift's day and the day after, so its window can reach into the shift across midnight. A window whose `to` is before its `from` ends the next day. A window whose `to` equals its `from`, such as `00:00`-`00:00`, lasts 24 hours. The editors save an end at midnight as `24:00`, but before they did, people saved all-day supplements as `00:00`-`00:00`, and older builds pay nothing for such a rule. The backend keeps `24:00` as the one saved form: a pay entry, shift or recurring shift written with a supplement ending at `00:00` is saved with `24:00` (`lib/shared/payroll/midnightEnds.ts`), so `00:00`-`00:00` from an older build becomes `00:00`-`24:00`.
3. Some rules apply to a subset of shifts:
   - `dates` and `excludedDates` match the date the window starts on.
   - `shiftStartDates` and `excludedShiftStartDates` match the shift's date.
   - `shiftStartBefore` keeps the rule only for shifts that start before that time.
4. The builder cuts the shift at its start, its end and every window edge inside it.
5. Each period takes the highest rate in each `stackingGroup` and adds the groups together. Rules without a group form one group, so ungrouped rules don't stack.

### F.8 Supplement Rate Resolution

```typescript
function resolveSupplementRate(rule: SupplementRule, baseRate: number): number {
  // Fixed amount per hour in the job currency
  if (rule.rate != null && Number.isFinite(rule.rate) && rule.rate >= 0) {
    return rule.rate;
  }

  // Percentage of the rule's own base, else the shift's base rate, never below minimumRate
  if (rule.percent != null && Number.isFinite(rule.percent) && rule.percent >= 0) {
    const basis = rule.percentageBaseRate ?? baseRate;
    const minimum = rule.minimumRate ?? 0;
    if (!Number.isFinite(basis) || basis < 0 || !Number.isFinite(minimum) || minimum < 0) return 0;
    return Math.max(minimum, (basis * rule.percent) / 100);
  }

  return 0;
}
```

**Stacking behavior:** The highest rate wins within a stacking group, and the groups add up (F.7, step 5).

### F.9 Break Deduction

Implemented in `BreakDeduction.swift` and `backend/convex/lib/shared/payroll/breaks.ts`:

Exact `custom_pause_windows` take precedence over automatic break deduction. When normalized pause windows are present, the engine clips those intervals from wage periods, sets `breakAudit.source = "custom_pause_windows"`, sets `method = "none"`, and does not run `applyBreakDeduction`.

```typescript
function applyBreakDeduction(
  periods: WagePeriod[],
  method: BreakMethod,
  thresholdHours: number,
  deductionHours: number,
  offsetMinutes?: number  // fixed_offset only
): { periods: WagePeriod[]; audit: BreakAudit } {
  const totalMinutes = periods.reduce((s, p) => s + Math.max(0, p.toMin - p.fromMin), 0);
  const totalHours = totalMinutes / 60;
  thresholdHours = Number.isFinite(thresholdHours) ? Math.max(0, thresholdHours) : totalHours;

  // Only deduct if shift exceeds threshold
  const sanitizedDeduction = Number.isFinite(deductionHours)
    ? Math.min(Math.max(0, deductionHours), totalHours) : 0;
  const toDeduct = method !== "none" && totalHours > thresholdHours ? sanitizedDeduction : 0;

  let adjusted = periods.map(p => ({ ...p }));
  const notes: string[] = [];

  if (toDeduct > 0 && method !== "none") {
    let remaining = Math.round(toDeduct * 60);

    if (method === "end_of_shift") {
      // subtract from the tail
      for (let i = adjusted.length - 1; i >= 0 && remaining > 0; i--) {
        const span = adjusted[i].toMin - adjusted[i].fromMin;
        const cut = Math.min(span, remaining);
        adjusted[i].toMin -= cut;
        remaining -= cut;
      }
      notes.push("Deducted at end of shift");
    } else if (method === "proportional") {
      // Deduct exact proportional fractions (not rounded to minutes)
      for (let i = 0; i < adjusted.length; i++) {
        const span = adjusted[i].toMin - adjusted[i].fromMin;
        const proportion = span / totalMinutes;
        const cutMinutes = proportion * toDeduct * 60;
        adjusted[i].toMin -= cutMinutes;
      }
      notes.push("Deducted proportionally across periods");
    } else if (method === "base_only") {
      // prefer periods with lowest supplement
      const order = adjusted
        .map((p, idx) => ({ idx, supplement: p.supplementRate }))
        .sort((a, b) => a.supplement - b.supplement)
        .map(o => o.idx);
      for (const i of order) {
        if (remaining <= 0) break;
        const span = adjusted[i].toMin - adjusted[i].fromMin;
        const cut = Math.min(span, remaining);
        adjusted[i].toMin -= cut;
        remaining -= cut;
      }
      notes.push("Deducted from base/lowest supplement periods first");
    }
    // trim empty periods
    adjusted = adjusted.filter(p => p.toMin > p.fromMin);
  }

  const paidMinutes = adjusted.reduce((sum, period) => sum + Math.max(0, period.toMin - period.fromMin), 0);
  const deductedHours = Math.max(0, totalMinutes - paidMinutes) / 60;
  const audit: BreakAudit = {
    method,
    thresholdHours,
    deductedHours,
    source: deductedHours > 0 ? "automatic_break" : "none",
    notes,
  };
  return { periods: adjusted, audit };
}
```

**Break method behaviors:**

| Method | Behavior |
|--------|----------|
| `proportional` | Deducts break time proportionally across all periods based on their duration |
| `base_only` | Deducts from periods with lowest supplement rate first |
| `end_of_shift` | Deducts from the last period(s) of the shift |
| `fixed_offset` | Deducts the clock interval that starts `break_offset_minutes` after shift start, at the rates of those minutes |
| `none` | No break deduction |

Both engines read a missing, negative or non-numeric `break_threshold_hours` as 5.5 and a missing `break_deduction_minutes` as 30. The editors and the MCP server offer 1-12 hours, 5-120 minutes and an offset of 0-720 minutes, from `PAY_LIMITS` in `backend/convex/lib/shared/payroll/limits.ts` and its Swift mirror `PayLimits`. The server refuses a changed threshold outside 0-24 hours, a changed length that isn't a whole number of minutes from 0 to 1440, and a `fixed_offset` break without a whole-minute offset in the editors' range.

`fixed_offset` uses the same threshold and length as the other methods, so a shift's paid hours don't depend on the method. The start is clamped to the shift: a break that would run past the end moves back to end with the shift, and a missing offset does the same. The interval keeps its clock position, so a break across a supplement edge or midnight deducts each minute at its own rate, and overtime counts the minutes around it in order. The audit's `appliedPauseWindows` holds the deducted window for shift details. Its clock times read a start at midnight as 00:00 and an end at midnight as 24:00.

**Threshold edge cases:**
- Shift exactly at threshold (e.g., 5.5h with 5.5h threshold): NO break applied (uses `>`, not `>=`)
- Shift shorter than break: Break capped at shift duration

### F.10 Pay Calculation

```typescript
let basePay = 0, supplementPay = 0;

for (const period of periods) {
  const hours = (period.toMin - period.fromMin) / 60;
  basePay += hours * period.baseRate;
  supplementPay += hours * period.supplementRate;
}

// Round once per pay component, after summing exact-minute contributions.
basePay = Math.round(basePay * 100 + 1e-5) / 100;
supplementPay = Math.round(supplementPay * 100 + 1e-5) / 100;
const gross = Math.round((basePay + supplementPay) * 100) / 100;
```

Break audits report the time actually removed. Disabled deductions, the `none` method and shifts at or below the threshold report zero deducted hours and `source = "none"`.

The earnings breakdown preserves explicit overtime intervals, including weekly resets at midnight. It restores only unpaid intervals at their original rates for the pre-deduction display, so an ordinary supplement replaced by overtime is never presented as a break deduction. Displayed deductions reconcile to the rounded pay components: the supplement part of a break deduction ends at the shift's own `supplementPay`, also when an own-wage addition makes that gross minus base. So base, supplements and overtime less the break deduction add up to gross on every surface.

The 1e-5 makes a sum on exactly half a cent round up. The overtime walk takes period edges through absolute seconds and back, which moves each by about 1e-9 minutes, and 17.25 hours at 219.26 would otherwise pay 3782.23 instead of 3782.24. `payTotals` (`@payroll`) and `SharingComputeCore.roundedPay` (Swift) use the same tolerance.

### F.11 Tax Calculation

`SharingComputeCore.computeShiftWithTax` sets each shift's tax, and `computeShiftsInRange` in `engine.ts` does the same in TypeScript. `computeShift` leaves tax out. The pay window decides the payout date, so a shift's payout month is not always the month after it.

```typescript
const job = shift.job_id ? jobsById[shift.job_id] : defaultJob;
// Nominal payday of the shift's pay window, before the weekend and holiday move.
const payoutDate = payoutSchedule(job, settings.payroll_day ?? 1).payoutDate(shift.shift_date);
const taxSnapshot = snapshotForDate(payoutDate, snapshotsForJob(job));
const taxEnabled = taxSnapshot?.tax_enabled ?? false;
const saved = taxSnapshot?.tax_percentage ?? 0;
const taxPercentage = Number.isFinite(saved) ? Math.min(Math.max(saved, 0), 100) : 0;

// The job's half_tax_month decides even when it is null. The setting counts only without a job.
const halfTaxMonth = job ? job.half_tax_month : settings.half_tax_month;
const halfTax = halfTaxMonth != null && halfTaxMonth === monthOf(payoutDate);
const effectiveTaxPct = taxEnabled ? taxPercentage / (halfTax ? 2 : 1) : 0;

const taxAmount = gross * (effectiveTaxPct / 100);
const net = gross - taxAmount;
```

### F.12 Complete Computation Flow (Pseudocode)

```
FUNCTION computeShift(shift, snapshot, presetRules):
  // 1. Parse times
  start_minutes = toMinutes(shift.start_time)
  end_minutes = toMinutes(shift.end_time)
  IF end_minutes <= start_minutes THEN
    end_minutes += 1440  // Cross-midnight

  // 2. Get weekday (1-7)
  date = parseDate(shift.shift_date)
  weekday = WEEKDAYS[date.dayOfWeek]

  // 3. Resolve base rate
  baseRate = snapshot?.hourly_wage OR shift.hourly_wage_snapshot OR 184.54

  // 4. Resolve supplement rules
  rules = shift.custom_supplements OR snapshot.supplements OR presetRules

  // 5. Build wage periods
  periods = buildWagePeriods(start, end, weekday, baseRate, rules)
  originalPeriods = copy(periods)

  // 6. Calculate raw duration
  totalMinutes = SUM(period.toMin - period.fromMin FOR period IN periods)
  durationHours = totalMinutes / 60

  // 7. Apply pause handling
  IF shift.custom_pause_windows EXISTS THEN
    periods, deductedHours, appliedPauseWindows =
      clipPeriodsByPauseWindows(periods, shift.custom_pause_windows, shift.start_time, shift.end_time)
    breakAudit = {
      method: "none",
      thresholdHours: 0,
      source: "custom_pause_windows",
      deductedHours,
      appliedPauseWindows,
      notes: appliedPauseWindows.length ? ["Deducted using custom pause windows"] : []
    }
  ELSE
    breakEnabled = snapshot.break_enabled OR true
    breakMethod = snapshot.break_method OR "proportional"
    threshold = snapshot.break_threshold_hours OR 5.5
    breakMinutes = breakEnabled ? (snapshot.break_deduction_minutes OR 30) : 0
    periods, breakAudit = applyBreakDeduction(periods, breakMethod, threshold, breakMinutes/60)
  ENDIF

  // 8. Calculate paid hours
  paidMinutes = SUM(period.toMin - period.fromMin FOR period IN periods)
  paidHours = paidMinutes / 60

  // 9. Calculate pay
  basePay = 0
  supplementPay = 0
  FOR period IN periods:
    hours = (period.toMin - period.fromMin) / 60
    basePay += hours * period.baseRate
    supplementPay += hours * period.supplementRate

  basePay = ROUND(basePay, 2)
  supplementPay = ROUND(supplementPay, 2)
  gross = ROUND(basePay + supplementPay, 2)

  RETURN {
    id: shift.id,
    durationHours,
    paidHours,
    basePay,
    supplementPay,
    gross,
    wagePeriods: periods,
    originalWagePeriods: originalPeriods,
    breakAudit
  }
```

### F.13 Weekly and daily overtime

Implemented in `SharingComputeCore` and in `applyWeeklyOvertime` in `backend/convex/lib/shared/payroll/calc.ts`. It runs once the engine has priced the range's shifts and removed conflicts.

- The snapshot on the shift's date holds the `overtime` config. The engine ignores the config when it is off, when the weekly threshold is not above 0, when `dailyThresholdHours` is set but not above 0 or above 24, when `dailyThresholdFrom` is set but not a valid YYYY-MM-DD date, or when `baseRate` or `premiumBaseMultiplier` is set but not above 0. It also ignores a config with an invalid rule, meaning one without days, with days outside 1-7, with `percent` not above 0, or with `from` not before `to`. Undated rules must cover every minute of each weekday, both as an ordinary day and as a holiday, or the engine ignores the config too.
- `followsAgreement` doesn't change pay. On an agreement entry it says whether the settings are the agreement's own, which the agreement upkeep keeps current ([payroll-history.md](payroll-history.md)).
- Paid minutes add up per effective job and ISO week. A week starts at 00:00 on Monday, and the engine splits a shift that crosses it. Within a week, periods count in time order, and shift ids break ties.
- Each week also counts ordinary minutes per calendar day, for `dailyThresholdHours`. A minute is past the threshold once the week has `weeklyThresholdHours × 60` minutes, or its day has `dailyThresholdHours × 60` ordinary minutes. Several shifts on one day share the day's count, a shift across midnight counts toward each day, and a break the engine removed counts toward neither. A minute that is overtime only because of its day doesn't count toward the week, so no minute is paid twice and a week's ordinary minutes stop at the weekly threshold. Without `dailyThresholdHours`, and on days before `dailyThresholdFrom`, the weekly count includes every minute, as before. A segment whose snapshot has no valid config counts as ordinary for both.
- A count within 0.000001 minutes of a threshold has reached it. Fractional break ends leave float residue, and without this margin a count just under the threshold hid it for the rest of the segment. Older versions missed some weekly overtime this way, so a few past weeks now show a few more overtime minutes.
- A minute past a threshold is overtime when a rule matches it. The engine pays it `rate + rate × premiumBaseMultiplier × percent / 100`. `rate` is the config's `baseRate`, else the period's base rate, and `percent` is the highest among the matching rules. The engine drops the ordinary supplement unless `retainSupplements` keeps it or `retainedSupplements` lists the supplements that apply instead.
- A rule matches by weekday, clock time and date. `dates` limits it to those dates and `excludedDates` removes some. On a Norwegian public holiday only rules with `appliesOnHolidays` match. A rule with all seven days and `appliesOnHolidays` matches only holidays.
- A minute after the threshold that no rule matches keeps its ordinary rate and is not overtime.
- `overtimeMinutes` is the shift's overtime and `preOvertimeGross` its gross before overtime.

Overtime counts on the clock of the shift's own date. A period's minutes count from 00:00 on the shift date, every day has 24 hours, and the part of a shift past 24:00 belongs to the next date from its 00:00. No time zone enters the calculation, so the days the clocks change count like any other day, and the figures are the same on every device and server. With a weekly threshold of 4 hours, a Sunday 18:00-02:00 shift has its overtime at 22:00-24:00 and starts Monday's week at 00:00, on 29 March 2026 and 25 October 2026 as on any other Sunday. `PayrollDayCalendar` in `SharingComputeCore.swift` and `calendar` in `calc.ts` hold these days and weeks.

Before version 3.8 the engine counted from the first instant of the local day, in the device's time zone in the app and the user's in the TypeScript port. After a clock change every time was then an hour off the clock, for the week split, the daily count and rule matching. That Sunday shift had one hour of overtime instead of two in March. Past weeks around a clock change can now show different overtime.

Paid hours are clock hours, here and in the rest of the engine. A 22:00-06:00 shift across a clock change pays 8 hours, though the person worked 7 or 9.

---

## G) Aggregations and Higher-Level Metrics

### G.1 Monthly Shift Totals

```typescript
// Resolve active dashboard scope first.
const primaryBucket = JobCurrencyAggregateResolver.resolve({
  shifts: displayedMonthShifts,
  jobs,
  fallbackCurrency,
}).primary;
const primaryMonthShifts = shiftsMatching(primaryBucket, displayedMonthShifts);

// Exclude higher-earning overlapping shifts inside the scoped shift set.
const excludedIds = buildExcludedShiftIds(primaryMonthShifts);
const included = primaryMonthShifts.filter(s => !excludedIds.has(s.id));

const aggregates = included.reduce((acc, shift) => ({
  totalHours: acc.totalHours + shift.computed.paidHours,
  totalEarnings: acc.totalEarnings + shift.computed.gross,
}), { totalHours: 0, totalEarnings: 0 });
```

**Filter:** Shifts where `startDate <= shift_date <= endDate`
**Dashboard scope:** The active iOS dashboard shows the primary job/currency bucket selected by `JobCurrencyAggregateResolver`. The default job bucket wins when it has positive gross; otherwise the highest-gross bucket wins. Secondary buckets feed mixed-currency UI, not the main monthly total.
**Adjustment policy:** Monthly shift totals remain shift-only. Payroll adjustments are added only to payout totals, not to hours or average-hourly metrics.

### G.2 Payout Totals

**Which shifts included:** Previous month's shifts (earnings month = current month - 1), grouped per job/currency for the active iOS payroll card.

**Calculation:**
```typescript
for (const job of jobsSortedByNextPayoutDate) {
  const payoutDate = adjustPayrollDate(job.payroll_day, visiblePayoutMonth, visiblePayoutYear);
  const jobShifts = previousMonthShifts.filter(s => effectiveJobId(s) === job.id);
  const shiftTotals = summarizeShiftTotals(jobShifts, halfTaxMonth, previousEarningsMonth);

  const jobAdjustments = payoutAdjustments.filter(a => effectiveJobId(a) === job.id);
  const adjustmentTotals = payrollAdjustmentTotals(
    jobAdjustments,
    adjustment => taxSettingsForAdjustment(adjustment),
    halfTaxMonth,
    visiblePayoutMonth
  );

  variants.push({
    job,
    payoutDate,
    gross: shiftTotals.gross + adjustmentTotals.gross,
    net: shiftTotals.net + adjustmentTotals.net,
    currency: job.currency,
  });
}
```

**Overlaps between jobs:** Overlapping shifts count once whatever their jobs, so exclude the higher-gross shift from the whole set before any grouping by job or currency, here and in G.1. `summarizeShiftTotals` only sees the overlaps inside the list it gets. The web does this in `homePay`, and iOS in `DashboardViewModel.buildHomePayrollCards`, before either builds the job variants above.

Only payable job variants with non-zero gross are considered for the visible payroll card. If multiple payable jobs share the same next adjusted payout date, the card combines them and exposes per-job breakdown rows. A combined card never adds jobs paid in different currencies. Its own gross, net and tax count the jobs paid in the default job's currency, or in the first job's when the default job is not on the payout, and the details list one total per currency. `payoutCardVariants` in `payout.ts` does the same for `PayEngineVectors.json`. Otherwise the next payable job variant is shown. For the current month, when none of its candidate payouts has pay, the card searches the payouts of the next three months in date order. The caller must price the shifts of those three months too, because a payout can pay shifts from its own month. When none of those has pay either, it shows the first payday with 0.

### G.2.1 Payroll Adjustment Totals

```typescript
function payrollAdjustmentTotals(adjustments, taxSettingsForAdjustment, halfTaxMonth, payoutMonth) {
  return adjustments
    .filter(a => !a.deleted_at)
    .reduce((totals, adjustment) => {
      const gross = adjustment.amount;
      if (adjustment.tax_treatment !== "gross_taxable") {
        return {
          gross: totals.gross + gross,
          net: totals.net + gross,
          taxEnabled: totals.taxEnabled,
        };
      }

      const tax = taxSettingsForAdjustment(adjustment);
      const pct = Math.min(Math.max(tax.percentage, 0), 100);
      const effectivePct = halfTaxMonth === payoutMonth ? pct / 2 : pct;
      const net = tax.enabled ? gross * (1 - effectivePct / 100) : gross;

      return {
        gross: totals.gross + gross,
        net: totals.net + net,
        taxEnabled: totals.taxEnabled || tax.enabled,
      };
    }, { gross: 0, net: 0, taxEnabled: false });
}
```

### G.3 Projected Total

**Definition:** Total earnings including future planned shifts

```typescript
const primaryBucket = JobCurrencyAggregateResolver.resolve(monthShifts, jobs, fallbackCurrency).primary;
const primaryMonthShifts = shiftsMatching(primaryBucket, monthShifts);

const totals = summarizeShiftTotals({
  shifts: primaryMonthShifts,
  now: new Date(),
  earningsMonth,
  halfTaxMonth,
});

const earnedToDate = taxEnabled ? totals.completedNet : totals.completedGross;
const projectedTotal = taxEnabled ? totals.net : totals.gross;
const hasFutureShifts = primaryBucket.plannedShiftCount > 0;
```

Completed totals use `Date.hasShiftEnded`, so a shift on the current date contributes to completed gross/net only after its end time. Future/planned counts come from the primary job/currency bucket.

### G.4 Next Shift Selection

```typescript
const today = new Date().toISOString().slice(0, 10);
const now = new Date();

// Find first shift that hasn't ended yet
const nextShift = shifts
  .filter(s => {
    if (s.shift_date > today) return true;
    if (s.shift_date < today) return false;

    // Same day: check if shift has ended
    const [endH, endM] = s.end_time.split(':').map(Number);
    const shiftEnd = new Date(now);
    shiftEnd.setHours(endH, endM, 0, 0);

    return now < shiftEnd;
  })
  .sort((a, b) => {
    // Sort by date, then by start time
    const dateCompare = a.shift_date.localeCompare(b.shift_date);
    if (dateCompare !== 0) return dateCompare;
    return a.start_time.localeCompare(b.start_time);
  })[0];
```

**Includes:** Both stored and virtual shifts

### G.5 Stats Aggregates

| Aggregate | Formula | Period |
|-----------|---------|--------|
| Total hours | `SUM(paidHours)` | Selected range |
| Total earnings | `SUM(gross)` | Selected range |
| Average per shift | `totalEarnings / shiftCount` | Selected range |
| Average hourly | `totalEarnings / totalHours` | Selected range |
| Month-over-month % | `(current - previous) / previous * 100` | Comparison |

### G.6 Conflict Exclusion

Implemented in `ConflictExclusion.swift`:

When multiple shifts overlap on the same date, only one contributes to earnings totals. The shift with the **lowest** gross earnings is kept; all higher-earning overlapping shifts are excluded (displayed with strikethrough).

**Algorithm:**
1. Group shifts by date
2. For each date with 2+ shifts, find overlapping clusters using union-find
3. For each cluster, sort by gross earnings ascending
4. Exclude all but the shift with lowest earnings

```typescript
function buildExcludedShiftIds(shifts: ShiftWithComputations[]): Set<string> {
  const result = new Set<string>();
  const shiftsByDate = groupByDate(shifts);

  for (const [date, shiftsOnDate] of shiftsByDate) {
    if (shiftsOnDate.length < 2) continue;

    // Find overlapping clusters using union-find
    const clusters = findOverlappingClusters(shiftsOnDate);

    for (const cluster of clusters) {
      if (cluster.length < 2) continue;

      // Sort by gross ascending, keep only the lowest
      cluster.sort((a, b) => a.computed.gross - b.computed.gross);
      for (let i = 1; i < cluster.length; i++) {
        result.add(cluster[i].id);
      }
    }
  }

  return result;
}
```

**Overlap detection:**
```typescript
function shiftsOverlap(a, b): boolean {
  let startA = toMinutes(a.start_time);
  let endA = toMinutes(a.end_time);
  let startB = toMinutes(b.start_time);
  let endB = toMinutes(b.end_time);

  // Handle cross-midnight
  if (endA <= startA) endA += 24 * 60;
  if (endB <= startB) endB += 24 * 60;

  return startA < endB && startB < endA;
}
```

**Rationale:** Users sometimes accidentally create overlapping shifts. By keeping only the lowest-earning shift in totals, we:
1. Prevent double-counting earnings
2. Preserve all shift data for viewing
3. Give visual feedback (strikethrough) for excluded shifts

### G.7 Historical Web Caching Note

The retired Next.js app previously used React request caching and Next.js tag invalidation around payroll-derived reads. That web-specific behavior is historical context only and is no longer part of the active product surface.

---

## H) Active Data Access and Sync

The active iOS app is local-first. Payroll reads are assembled from SwiftData repositories and are recalculated in memory from local rows. Supabase remains the sync backend and the shared server-side source for server tools, but the retired Next.js SSR windowing and cache-tag invalidation model is no longer part of the app behavior.

### H.1 iOS Local Read Context

`MonthlyPayrollReadService` builds the payroll read context:

```swift
PayrollReadContext(
  userId: userId,
  settings: settingsRepository.getSettings(for: userId),
  snapshots: snapshotsRepository.getSnapshots(for: userId, jobId: jobId),
  recurringShifts: recurringShiftsRepository.getRecurringShifts(for: userId, jobId: jobId),
  jobs: jobsRepository.getNonDeletedJobs(for: userId)
)
```

Stored shifts are loaded for the requested inclusive date range, optionally filtered by job. The engine then generates matching virtual shifts locally from recurring templates and computes all payroll values from local rows.

### H.2 Sync-Relevant Tables

The local-first sync model depends on `updated_at`, `revision`, and `deleted_at` metadata on payroll-related tables:

| Table | Sync role |
|-------|-----------|
| `user_shifts` | Stored shifts and per-shift pause/supplement/note overrides |
| `recurring_shifts` | Recurring templates and date-specific overrides |
| `wage_snapshots` | Job-scoped wage/tax/break history |
| `jobs` | Employer configuration, job currency, and payroll-day ownership |
| `payroll_adjustments` | Payout-level manual additions/corrections |
| `user_settings` | Global preferences and legacy default-job mirrors |

Soft-deleted rows remain in sync long enough for clients to observe deletes, then are purged by the soft-delete cleanup job.

### H.3 Shared Server-Side Path

Convex code uses `backend/convex/lib/shared/payroll/*`. `computeShift` prices one shift with a snapshot the caller picked. `computeShiftsForMonth` takes the synced rows and does what the app does: snapshot scopes, tax by payout date, recurring shifts, conflicts and weekly overtime. The module has no Convex or Node dependencies, so the web app imports it too.

### H.4 Public Documentation Surface

The marketing site renders a public, structured payroll docs page at `marketing/app/docs/payroll/page.tsx`. That page should stay conceptually aligned with this Markdown spec, but the implementation source of truth remains the iOS payroll code listed in the appendix.

---

## I) Test Vectors and Fixtures

### Test Case Factory

```typescript
function createShift(overrides: Partial<ShiftRow> = {}): ShiftRow {
  return {
    id: crypto.randomUUID(),
    user_id: "test-user-id",
    job_id: "test-job-id",   // Added: all shifts now have a job_id
    shift_date: "2025-01-15",
    start_time: "09:00",
    end_time: "17:00",
    ...overrides,
  };
}

function createJob(overrides: Partial<Job> = {}): Job {
  return {
    id: "test-job-id",
    user_id: "test-user-id",
    name: "Jobb",
    is_default: true,
    sort_order: 0,
    payroll_day: 15,
    half_tax_month: null,
    monthly_goal: 20000,
    ...overrides,
  };
}

function createSnapshot(overrides: Partial<WageSnapshot> = {}): WageSnapshot {
  return {
    id: crypto.randomUUID(),
    user_id: "test-user-id",
    from_date: null,
    hourly_wage: 185.00,
    wage_level: 2,
    supplements: { rules: PRESET_SUPPLEMENT_RULES },
    tax_enabled: false,
    tax_percentage: 0,
    break_enabled: true,
    break_method: "proportional",
    break_threshold_hours: 5.5,
    break_deduction_minutes: 30,
    ...overrides,
  };
}

function createSettings(overrides: Partial<UserSettings> = {}): UserSettings {
  return {
    payroll_day: 15,
    half_tax_month: null,
    monthly_goal: 20000,
    ...overrides,
  };
}
```

### Test Case 1: Basic Weekday Shift (No Supplements)

**Inputs:**
```typescript
const shift = createShift({
  shift_date: "2025-01-15", // Wednesday
  start_time: "09:00",
  end_time: "14:00",
});

const snapshot = createSnapshot({
  hourly_wage: 185.00,
  supplements: { rules: [] }, // No supplements
  break_enabled: false,
});
```

**Expected outputs:**
```typescript
{
  durationHours: 5.00,
  paidHours: 5.00,
  basePay: 925.00,      // 5h × 185
  supplementPay: 0,
  gross: 925.00,
}
```

### Test Case 2: Weekday Evening Shift (With Supplement)

**Inputs:**
```typescript
const shift = createShift({
  shift_date: "2025-01-15", // Wednesday
  start_time: "17:00",
  end_time: "22:00",
});

const snapshot = createSnapshot({
  hourly_wage: 185.00,
  supplements: { rules: [
    { days: [1,2,3,4,5], from: "18:00", to: "21:00", rate: 22 },
    { days: [1,2,3,4,5], from: "21:00", to: "24:00", rate: 45 },
  ]},
  break_enabled: false,
});
```

**Expected outputs:**
```typescript
{
  durationHours: 5.00,
  paidHours: 5.00,
  basePay: 925.00,      // 5h × 185
  supplementPay: 111.00, // 1h×0 + 3h×22 + 1h×45 = 0 + 66 + 45
  gross: 1036.00,
}
```

### Test Case 3: Cross-Midnight Shift

**Inputs:**
```typescript
const shift = createShift({
  shift_date: "2025-01-15", // Wednesday
  start_time: "22:00",
  end_time: "06:00",
});

const snapshot = createSnapshot({
  hourly_wage: 185.00,
  supplements: { rules: [
    { days: [1,2,3,4,5], from: "21:00", to: "24:00", rate: 45 },
  ]},
  break_enabled: true,
  break_threshold_hours: 5.5,
  break_deduction_minutes: 30,
});
```

**Expected outputs:**
```typescript
{
  durationHours: 8.00,        // 22:00 to 06:00 = 8 hours
  paidHours: 7.50,            // 8h - 0.5h break
  basePay: 1387.50,           // 7.5h × 185, rounded once (F.10), not per period
  supplementPay: 84.38,       // 1.875h × 45 = 84.375 (proportional: 2h loses 2/8 × 0.5h)
  gross: 1471.88,
}
```

### Test Case 4: Sunday Full Day (High Supplement)

**Inputs:**
```typescript
const shift = createShift({
  shift_date: "2025-01-19", // Sunday
  start_time: "08:00",
  end_time: "16:00",
});

const snapshot = createSnapshot({
  hourly_wage: 185.00,
  supplements: { rules: [
    { days: [7], from: "00:00", to: "24:00", rate: 115 },
  ]},
  break_enabled: true,
  break_threshold_hours: 5.5,
  break_deduction_minutes: 30,
});
```

**Expected outputs:**
```typescript
{
  durationHours: 8.00,
  paidHours: 7.50,
  basePay: 1387.50,      // 7.5h × 185
  supplementPay: 862.50, // 7.5h × 115
  gross: 2250.00,
}
```

### Test Case 5: Break Threshold Edge Case (Exactly At Threshold)

**Inputs:**
```typescript
const shift = createShift({
  shift_date: "2025-01-15",
  start_time: "09:00",
  end_time: "14:30", // Exactly 5.5 hours
});

const snapshot = createSnapshot({
  hourly_wage: 185.00,
  break_enabled: true,
  break_threshold_hours: 5.5,
  break_deduction_minutes: 30,
});
```

**Expected outputs:**
```typescript
{
  durationHours: 5.50,
  paidHours: 5.50,       // NO break (threshold uses >)
  basePay: 1017.50,
  supplementPay: 0,
  gross: 1017.50,
}
```

### Test Case 6: Break Deduction Methods

**a) Proportional:**
```typescript
const snapshot = createSnapshot({
  break_method: "proportional",
});
// Break distributed across all periods proportionally
```

**b) Base Only:**
```typescript
const snapshot = createSnapshot({
  break_method: "base_only",
});
// Break deducted from periods with lowest supplement first
```

**c) End of Shift:**
```typescript
const snapshot = createSnapshot({
  break_method: "end_of_shift",
});
// Break deducted from last period(s) only
```

### Test Case 7: Snapshot Selection (Wage vs Tax)

**Inputs:**
```typescript
const shift = createShift({
  shift_date: "2025-01-15",
});

const settings = createSettings({
  payroll_day: 20,
});

// Snapshots:
const baseline = createSnapshot({
  from_date: null,
  hourly_wage: 180.00,
  tax_percentage: 25,
});

const january = createSnapshot({
  from_date: "2025-01-01",
  hourly_wage: 185.00,
  tax_percentage: 30,
});

const february = createSnapshot({
  from_date: "2025-02-01",
  hourly_wage: 190.00,
  tax_percentage: 35,
});
```

**Logic:**
- Shift date: 2025-01-15
- Payout date: 2025-02-20 (January earnings paid in February)
- **Wage snapshot** (by shift date): `january` (`from_date: 2025-01-01` <= `2025-01-15`)
- **Tax snapshot** (by payout date): `february` (`from_date: 2025-02-01` <= `2025-02-20`)
- Hourly wage used: **185.00** (from january snapshot)
- Tax percentage used: **35%** (from february snapshot)

### Test Case 8: Tax Calculation with Half-Tax Month

**Inputs:**
```typescript
const shift = createShift({
  shift_date: "2025-11-15", // November
});

const snapshot = createSnapshot({
  tax_enabled: true,
  tax_percentage: 30,
});

const settings = createSettings({
  half_tax_month: 12, // December (payout month for November shifts)
});
```

**Expected:**
```typescript
// Payout month = December
// Half-tax applies because halfTaxMonth === payoutMonth
const effectiveTaxPct = 30 / 2 = 15;
const taxAmount = gross * 0.15;
```

### Test Case 9: Holiday Payout Adjustment

**Inputs:**
```typescript
const payrollDay = 17; // Constitution Day
const month = 4;       // May (0-indexed)
const year = 2025;
const locale = "no";
```

**Expected:**
```typescript
// May 17, 2025 is Constitution Day (holiday)
// May 16 is Friday (valid)
const adjustedDate = new Date(2025, 4, 16); // May 16
```

### Test Case 10: Percent Supplement

**Inputs:**
```typescript
const shift = createShift({
  shift_date: "2025-01-15",
  start_time: "18:00",
  end_time: "22:00",
});

const snapshot = createSnapshot({
  hourly_wage: 200.00,
  supplements: { rules: [
    { days: [3], from: "18:00", to: "24:00", percent: 50 }, // 50% of base
  ]},
  break_enabled: false,
});
```

**Expected outputs:**
```typescript
{
  durationHours: 4.00,
  paidHours: 4.00,
  basePay: 800.00,       // 4h × 200
  supplementPay: 400.00, // 4h × (200 × 0.50)
  gross: 1200.00,
}
```

### Test Case 11: Virtual Shift from Recurring

**Inputs:**
```typescript
const recurringShift = {
  id: "recurring-123",
  start_time: "09:00",
  end_time: "17:00",
  repeat_interval_weeks: 1, // Every 2 weeks
  selected_days: { "3": "2025-01-15" }, // Wednesday anchor
  end_condition: null,
  exclusions: ["2025-01-29"],
};

const month = { year: 2025, month: 1 }; // January
```

**Expected virtual shifts:**
```typescript
[
  { date: "2025-01-15", weekday: 3 }, // Anchor
  // 2025-01-22 skipped (wrong phase - 1 week gap, need 2 weeks)
  // 2025-01-29 in phase but excluded
]
```

### Test Case 12: Supplement Window Crossing Midnight

**Inputs:**
```typescript
const shift = createShift({
  shift_date: "2025-01-18", // Saturday
  start_time: "20:00",
  end_time: "02:00",
});

const snapshot = createSnapshot({
  hourly_wage: 185.00,
  supplements: { rules: [
    { days: [6], from: "18:00", to: "24:00", rate: 110 }, // Saturday evening
    { days: [7], from: "00:00", to: "24:00", rate: 115 }, // Sunday all day
  ]},
  break_enabled: false,
});
```

**Expected outputs:**
```typescript
{
  durationHours: 6.00,
  paidHours: 6.00,
  // 20:00-00:00 (4h) at Saturday rate 110
  // 00:00-02:00 (2h) at Sunday rate 115
  basePay: 1110.00,       // 6h × 185
  supplementPay: 670.00,  // 4h×110 + 2h×115
  gross: 1780.00,
}
```

### Test Case 13: Conflict Exclusion (Overlapping Shifts)

**Inputs:**
```typescript
const shifts = [
  createShift({
    id: "shift-a",
    shift_date: "2025-01-15",
    start_time: "09:00",
    end_time: "17:00", // Gross: 1387.50 (7.5 paid hours × 185)
  }),
  createShift({
    id: "shift-b",
    shift_date: "2025-01-15",
    start_time: "14:00",
    end_time: "22:00", // Gross: 1491.56 (higher due to evening supplement)
  }),
];
```

**Expected:**
```typescript
// shift-a and shift-b overlap (14:00-17:00)
// shift-a has lower gross (1387.50) → included in totals
// shift-b has higher gross (1491.56) → excluded from totals, shown with strikethrough

const excludedIds = buildExcludedShiftIds(shifts);
expect(excludedIds.has("shift-b")).toBe(true);
expect(excludedIds.has("shift-a")).toBe(false);

// Monthly total = 1387.50 (only shift-a counted)
```

### Test Case 14: Payroll Adjustment with Half-Tax

**Inputs:**
```typescript
const adjustment = {
  amount: 1000,
  tax_treatment: "gross_taxable",
  payout_date: "2025-12-15",
};

const payoutTax = {
  enabled: true,
  percentage: 30,
};

const halfTaxMonth = 12;
```

**Expected:**
```typescript
// Payout month = December, so half-tax applies.
const effectiveTaxPct = 30 / 2; // 15%

{
  gross: 1000.00,
  net: 850.00,
  taxEnabled: true,
}
```

---

## Appendix: File Location Reference

The app and widget use the same Foundation-only payroll code in `ios/Shared`. The share and Siri extensions also compile that code through their shared messaging dependency. The notification service compiles no payroll code.

| Component/Module | Path Alias | Purpose |
|------------------|------------|---------|
| `SharingComputeCore` | `ios/Shared/SharingComputeCore.swift` | Payroll, overtime, payout-date tax lookup, recurrence, and conflict selection |
| `PayrollEngine` | `ios/TidexApp/Services/Payroll/PayrollEngine.swift` | App model adapter and monthly totals |
| `PayrollCalculator` | `ios/TidexApp/Services/Payroll/PayrollCalculator.swift` | App adapter for per-shift pay and rounding |
| `WagePeriodBuilder` | `ios/Shared/WagePeriodBuilder.swift` | Time period construction |
| `BreakDeduction` | `ios/Shared/BreakDeduction.swift` | Automatic break deduction logic |
| `PayrollAdjustmentCalculator` | `ios/TidexApp/Services/Payroll/PayrollAdjustmentCalculator.swift` | Payout-level adjustment totals |
| `ConflictExclusion` | `ios/TidexApp/Services/Payroll/ConflictExclusion.swift` | Overlap cluster exclusion |
| `RecurringShiftGenerator` | `ios/TidexApp/Services/Payroll/RecurringShiftGenerator.swift` | App adapter for shared virtual shift generation |
| `PayoutSchedule` | `ios/Shared/PayPeriod.swift` | Per-job payout dates |
| `NorwegianHolidays` | `ios/Shared/NorwegianHolidays.swift` | Holiday dates and Easter calculation |
| `MonthlyPayrollReadService` | `ios/TidexApp/Services/Payroll/MonthlyPayrollReadService.swift` | Local-first payroll input loading |
| `PayrollDateAdjuster` | `ios/TidexApp/Shared/Utilities/PayrollDateAdjuster.swift` | Display payroll date adjustment |
| `computeShift` | `backend/convex/lib/shared/payroll/calc.ts` | Shared TypeScript per-shift calculation |
| `buildWagePeriods` | `backend/convex/lib/shared/payroll/periods.ts` | Shared TypeScript period construction |
| `applyBreakDeduction` | `backend/convex/lib/shared/payroll/breaks.ts` | Shared TypeScript break deduction |
| `applyCustomPauseWindowClipping` | `backend/convex/lib/shared/payroll/pauseWindows.ts` | Exact pause-window clipping |
| `computeShiftsForMonth` | `backend/convex/lib/shared/payroll/engine.ts` | TypeScript port of `SharingComputeCore`'s range pricing |
| `payroll_adjustments` SQL | `supabase/migrations/20260514000516_add_payroll_adjustments.sql` | Manual payout corrections |
| Public docs page | `marketing/app/docs/payroll/page.tsx` | Public rendered payroll documentation |

---

## Appendix: Implementation Notes

### Notes for Non-TypeScript Implementations

1. **Time handling**: Shift times are local wall-clock times. No pay figure needs a time zone, overtime included (F.13). Only "today" and whether a shift has ended use the user's zone
2. **Date parsing**: Parse plain dates as calendar dates, not as instants
3. **Numeric precision**: Use decimal types or fixed-point arithmetic for currency
4. **JSON parsing**: `supplements.rules` may be nested inside `{ rules: [...] }` object
5. **Job resolution**: A shift without `job_id` should be assigned the user's default job before calculation

### Common Pitfalls

1. **Supplement day numbering**: Days are 1-7 (Monday-Sunday), not 0-6
2. **Weekday calculation**: JavaScript's `getDay()` returns 0-6 (Sunday-Saturday), needs mapping
3. **Break threshold**: Uses strict `>` comparison, not `>=`
4. **Payout month calculation**: January + 1 = February (handle year rollover)
5. **Snapshot selection**: Two different lookups required, both job-scoped:
   - Wage/supplements/break: Use **shift date** + **shift's job_id**
   - Tax settings: Use the **nominal payout date** of the shift's pay window + **shift's job_id**
6. **Cross-midnight**: End time can be less than start time (add 24 hours)
7. **Payroll day resolution**: The shift's job `payroll_day` (the default job's for a shift without a job), then `user_settings.payroll_day`, then the 1st
8. **Legacy snapshots**: Snapshots with `job_id = NULL` serve as fallback; do not discard them

---

## Verification Log

---

**Date:** 2026-05-17
**Version:** 3.2

### Current Alignment Pass

Verified this document against:
- iOS payroll services in `ios/TidexApp/Services/Payroll/`
- iOS local models/repositories for wage snapshots, jobs, shifts, recurring shifts, and payroll adjustments
- Shared TypeScript payroll helpers in `supabase/functions/_shared/payroll/`
- Supabase migrations for multi-job support, exact pause windows, shift notes, job currencies, monthly goal overrides, and payroll adjustments
- Public payroll docs page in `marketing/app/docs/payroll/page.tsx`

### Changes Made

- Updated the spec version/date and active entry points to reflect the native iOS app plus shared TypeScript helpers
- Replaced retired Next.js UI, SSR, API route, DAL cache, and Effect-service descriptions with active iOS local-first read/sync behavior
- Added exact pause windows, break audit source metadata, private shift notes, recurring date-specific notes, job currencies, monthly goal overrides, and sync metadata
- Added payroll adjustments, including schema, tax treatments, payout filtering, and gross/net aggregation behavior
- Corrected cross-midnight supplement behavior: rules are matched by the shift weekday and projected into the extended timeline; next-calendar-day rules are not automatically applied
- Clarified job-scoped snapshot fallback differences between shared TypeScript and iOS local rollout compatibility
- Updated the implementation appendix to real current file paths

---

## Verification Checklist

### Schema (Section B)
- [x] All tables verified against Supabase schema
- [x] All columns verified with correct types and nullability
- [x] No missing payroll-related tables
- [x] No missing payroll-related columns

### Functions (All Sections)
- [x] All file paths verified to exist
- [x] All function names verified
- [x] All function signatures match documented

### Formulas (Section F)
- [x] Break deduction formulas verified
- [x] Supplement calculation verified
- [x] Snapshot selection logic verified
- [x] Payout date calculation verified
- [x] Tax calculation verified
- [x] Rounding behavior verified

### App Surfaces (Section C)
- [x] Active iOS dashboard, payroll card/details, shift, and stats surfaces documented
- [x] Retired web app surfaces marked historical

### Data Flow (Section H)
- [x] iOS local-first read context documented
- [x] Sync metadata tables documented
- [x] Shared server-side path documented

### Test Vectors (Section I)
- [x] Existing test vectors reviewed for current behavior
- [x] Payroll adjustment behavior added to the spec

### Completeness
- [x] No undocumented tables used in payroll
- [x] No undocumented functions in calculation chain
- [x] No undocumented user settings affecting calculations
- [x] Recurrence/virtual shifts documented

---

**Date:** 2026-05-29
**Version:** 3.3

### Current Alignment Pass

Verified this document against:
- `ios/TidexApp/Services/Payroll/PayrollEngine.swift`
- `ios/TidexApp/Services/Payroll/PayrollCalculator.swift`
- `ios/TidexApp/Services/Payroll/PayrollAdjustmentCalculator.swift`
- `ios/TidexApp/Services/Payroll/JobCurrencyAggregateResolver.swift`
- `ios/TidexApp/Storage/Repositories/SnapshotsRepository.swift`
- `ios/TidexApp/Features/Dashboard/DashboardViewModel+Payroll.swift`
- `supabase/functions/_shared/payroll/calc.ts`
- `marketing/app/docs/payroll/page.tsx`

### Changes Made

- Clarified active iOS snapshot scope selection versus the reference TypeScript bucket resolver
- Updated aggregation docs for primary job/currency dashboard scope, completed-shift detection, and payroll-card variants
- Bumped the public docs version marker in the marketing payroll spec
