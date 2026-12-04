import { zonedISODate } from "./dates";
import { type PricedShift, shiftGrossPay, shiftNetPay } from "./engine";
import type { PayJobRow } from "./rows";
import { addTotals, hasShiftEnded, type ShiftTotals, summarizeShiftTotals, ZERO_TOTALS } from "./totals";

// Pay per job and currency, and the bucket headline numbers use. Amounts are never converted
// between currencies. Port of JobCurrencyAggregateResolver and EarningsTotals in
// ios/TidexApp/Services/Payroll.

export type JobCurrencyAggregateEntry = {
  /** `jobId|currency`, or `__currency__|currency` when several jobs share the primary currency. */
  key: string;
  jobId: string;
  jobName: string;
  currency: string;
  grossAmount: number;
  netAmount: number;
  /** Net when any shift has tax, else gross. */
  displayAmount: number;
  shiftCount: number;
  completedShiftCount: number;
  /** Shifts on later days than today. */
  plannedShiftCount: number;
  hasTaxEnabled: boolean;
};

export type JobCurrencyAggregate = {
  primary: JobCurrencyAggregateEntry;
  secondary: JobCurrencyAggregateEntry[];
  hasMixedCurrency: boolean;
};

const CURRENCY_KEY_PREFIX = "__currency__|";

type ResolutionContext = {
  jobsById: Map<string, PayJobRow>;
  fallbackCurrency: string;
  defaultJobId: string;
  defaultCurrency: string;
  defaultJobName: string;
};

/** Unlike the engine, the default here is the first active, unarchived job marked default. */
function resolutionContext(jobs: PayJobRow[], fallbackCurrency: string): ResolutionContext {
  const active = jobs.filter((job) => job.deleted_at == null && job.archived_at == null);
  const fallbackDefault =
    active.find((job) => job.is_default) ?? active[0] ?? jobs.find((job) => job.is_default) ?? jobs[0];
  return {
    jobsById: new Map(jobs.map((job) => [job.id, job])),
    fallbackCurrency,
    defaultJobId: fallbackDefault?.id ?? "default",
    defaultCurrency: fallbackDefault?.currency ?? fallbackCurrency,
    defaultJobName: fallbackDefault?.name ?? "Jobb",
  };
}

type Identity = { key: string; jobId: string; jobName: string; currency: string };

/** A shift's bucket comes from its stored job, not the engine's default-job fallback. */
function identity(shift: PricedShift, context: ResolutionContext): Identity | null {
  const jobId = shift.shift.job_id ?? context.defaultJobId;
  if (jobId === "") return null;
  const job = context.jobsById.get(jobId);
  const currency = job?.currency ?? context.fallbackCurrency;
  return { key: `${jobId}|${currency}`, jobId, jobName: job?.name ?? context.defaultJobName, currency };
}

/** localizedCaseInsensitiveCompare */
function compareNames(a: string, b: string): number {
  return a.localeCompare(b, undefined, { sensitivity: "accent" });
}

/** Buckets shifts by job and currency and picks the primary one: the default job's, else the highest gross. */
export function resolveJobCurrencyAggregate(
  shifts: PricedShift[],
  jobs: PayJobRow[],
  fallbackCurrency: string,
  now: Date,
  timeZone: string,
): JobCurrencyAggregate {
  const context = resolutionContext(jobs, fallbackCurrency);
  const today = zonedISODate(now, timeZone);
  const buckets = new Map<string, Omit<JobCurrencyAggregateEntry, "key" | "displayAmount">>();
  for (const shift of shifts) {
    const id = identity(shift, context);
    if (id === null) continue;
    const bucket = buckets.get(id.key) ?? {
      jobId: id.jobId,
      jobName: id.jobName,
      currency: id.currency,
      grossAmount: 0,
      netAmount: 0,
      shiftCount: 0,
      completedShiftCount: 0,
      plannedShiftCount: 0,
      hasTaxEnabled: false,
    };
    bucket.grossAmount += shiftGrossPay(shift);
    bucket.netAmount += shift.taxEnabled ? shiftNetPay(shift) : shiftGrossPay(shift);
    bucket.shiftCount += 1;
    bucket.hasTaxEnabled ||= shift.taxEnabled;
    if (hasShiftEnded(shift.shift, now, timeZone)) bucket.completedShiftCount += 1;
    else if (shift.shift.shift_date > today) bucket.plannedShiftCount += 1;
    buckets.set(id.key, bucket);
  }

  const entries: JobCurrencyAggregateEntry[] = [...buckets]
    .map(([key, bucket]) => ({
      key,
      ...bucket,
      displayAmount: bucket.hasTaxEnabled ? bucket.netAmount : bucket.grossAmount,
    }))
    .sort(
      (a, b) =>
        (a.grossAmount !== b.grossAmount ? b.grossAmount - a.grossAmount : 0) ||
        b.shiftCount - a.shiftCount ||
        compareNames(a.jobName, b.jobName),
    );

  const primary = primaryEntry(entries, context);
  const secondary = entries
    .filter((entry) => entry.currency !== primary.currency && entry.grossAmount > 0)
    .sort(
      (a, b) => (a.grossAmount !== b.grossAmount ? b.grossAmount - a.grossAmount : 0) || compareNames(a.jobName, b.jobName),
    );
  const currencies = new Set(
    [primary, ...secondary].filter((entry) => entry.grossAmount > 0).map((entry) => entry.currency),
  );
  return { primary, secondary, hasMixedCurrency: currencies.size > 1 };
}

function primaryEntry(entries: JobCurrencyAggregateEntry[], context: ResolutionContext): JobCurrencyAggregateEntry {
  const representative =
    entries.find((entry) => entry.jobId === context.defaultJobId && entry.grossAmount > 0) ??
    entries.find((entry) => entry.grossAmount > 0);
  if (representative !== undefined) return withCurrencyPeers(representative, entries);
  return {
    key: `${context.defaultJobId}|${context.defaultCurrency}`,
    jobId: context.defaultJobId,
    jobName: context.defaultJobName,
    currency: context.defaultCurrency,
    grossAmount: 0,
    netAmount: 0,
    displayAmount: 0,
    shiftCount: 0,
    completedShiftCount: 0,
    plannedShiftCount: 0,
    hasTaxEnabled: false,
  };
}

/** Other jobs in the representative's currency join it in one entry. */
function withCurrencyPeers(
  representative: JobCurrencyAggregateEntry,
  entries: JobCurrencyAggregateEntry[],
): JobCurrencyAggregateEntry {
  const peers = entries.filter((entry) => entry.currency === representative.currency);
  if (peers.length <= 1) return peers[0] ?? representative;
  const sum = (pick: (entry: JobCurrencyAggregateEntry) => number) => peers.reduce((total, entry) => total + pick(entry), 0);
  const hasTaxEnabled = peers.some((entry) => entry.hasTaxEnabled);
  const grossAmount = sum((entry) => entry.grossAmount);
  const netAmount = sum((entry) => entry.netAmount);
  return {
    key: `${CURRENCY_KEY_PREFIX}${representative.currency}`,
    jobId: representative.jobId,
    jobName: representative.jobName,
    currency: representative.currency,
    grossAmount,
    netAmount,
    displayAmount: hasTaxEnabled ? netAmount : grossAmount,
    shiftCount: sum((entry) => entry.shiftCount),
    completedShiftCount: sum((entry) => entry.completedShiftCount),
    plannedShiftCount: sum((entry) => entry.plannedShiftCount),
    hasTaxEnabled,
  };
}

/** The shifts an entry adds up: its job's, or every shift in its currency for a merged entry. */
export function shiftsMatchingEntry(
  entry: JobCurrencyAggregateEntry,
  shifts: PricedShift[],
  jobs: PayJobRow[],
  fallbackCurrency: string,
): PricedShift[] {
  const context = resolutionContext(jobs, fallbackCurrency);
  return shifts.filter((shift) => {
    const id = identity(shift, context);
    if (id === null) return false;
    return entry.key.startsWith(CURRENCY_KEY_PREFIX) ? id.currency === entry.currency : id.key === entry.key;
  });
}

export function shiftsInCurrency(
  shifts: PricedShift[],
  currency: string,
  jobs: PayJobRow[],
  fallbackCurrency: string,
): PricedShift[] {
  const context = resolutionContext(jobs, fallbackCurrency);
  return shifts.filter((shift) => identity(shift, context)?.currency === currency);
}

/** Whether a job's pay belongs to an entry. */
export function entryMatchesJob(
  entry: JobCurrencyAggregateEntry,
  jobId: string | null,
  jobs: PayJobRow[],
  fallbackCurrency: string,
  defaultJobId: string | null = null,
): boolean {
  const context = resolutionContext(jobs, fallbackCurrency);
  const effectiveJobId = jobId ?? defaultJobId ?? context.defaultJobId;
  if (effectiveJobId === "") return false;
  const currency = context.jobsById.get(effectiveJobId)?.currency ?? fallbackCurrency;
  if (entry.key.startsWith(CURRENCY_KEY_PREFIX)) return currency === entry.currency;
  return effectiveJobId === entry.jobId && currency === entry.currency;
}

/**
 * Home's total card: the primary bucket over every month's shifts, then each month's shifts in
 * it summed with that month's half tax. Port of EarningsTotals.compute.
 */
export function earningsTotals(
  shiftsByMonth: { month: number; shifts: PricedShift[] }[],
  jobs: PayJobRow[],
  fallbackCurrency: string,
  halfTaxMonth: number | null,
  now: Date,
  timeZone: string,
): { aggregate: JobCurrencyAggregate; totals: ShiftTotals } {
  const aggregate = resolveJobCurrencyAggregate(
    shiftsByMonth.flatMap((month) => month.shifts),
    jobs,
    fallbackCurrency,
    now,
    timeZone,
  );
  const totals = shiftsByMonth.reduce(
    (sum, month) =>
      addTotals(
        sum,
        summarizeShiftTotals(shiftsMatchingEntry(aggregate.primary, month.shifts, jobs, fallbackCurrency), {
          halfTaxMonth,
          earningsMonth: month.month,
          now,
          timeZone,
        }),
      ),
    ZERO_TOTALS,
  );
  return { aggregate, totals };
}
