import type { SupplementRule } from "@payroll";
import { localDate } from "@/features/shifts/dates";
import { supplementRates } from "@/features/pay/model/supplementRates";
import { SupplementRateRow } from "@/features/pay/sections/SupplementRateRow";
import { endTimeText } from "@/features/shifts/time";
import { formatMoney } from "@/ui/format";
import { type AdminUserStats, type AdminWageSetup, dayText, humanize, number, relativeTime } from "./api";
import { Disclosure, Fact, FactGroup, GroupHeader } from "./components";
import { cn } from "@/ui/cn";

const PERMISSION: Record<string, string> = {
  authorized: "Allowed",
  denied: "Denied",
  not_determined: "Not asked yet",
  provisional: "Provisional",
  ephemeral: "Ephemeral",
  available: "On",
  restricted: "Restricted",
  light: "Light",
  dark: "Dark",
};
const label = (code: string | null | undefined) => (code ? (PERMISSION[code] ?? code) : null);

/** Usage, friends, support, app and device sections of AdminUserStatsSections. */
export function UserStatsSections({ stats }: { stats: AdminUserStats }) {
  const app = stats.appActivity;
  const version = (v: string | null | undefined, build: string | null | undefined) => [v, build ? `(${build})` : null].filter(Boolean).join(" ") || null;
  return (
    <>
      <FactGroup title="Usage">
        <Fact label="First shift">{dayText(stats.firstShiftDate)}</Fact>
        <Fact label="Latest shift">{dayText(stats.latestShiftDate)}</Fact>
        <Fact label="Upcoming shifts">{number(stats.upcomingShiftCount)}</Fact>
        <Fact label="Last shift added">{relativeTime(stats.lastShiftAddedAt)}</Fact>
        <Fact label="Jobs">{number(stats.jobCount)}</Fact>
        <Fact label="Recurring schedules">{number(stats.recurringScheduleCount)}</Fact>
        <Fact label="Calendar events">{number(stats.eventCount)}</Fact>
        <Fact label="Calendar feed">
          {!stats.hasCalendarFeed ? "Off" : stats.calendarFeedLastUsedAt ? `Used ${relativeTime(stats.calendarFeedLastUsedAt)}` : "On, never fetched"}
        </Fact>
      </FactGroup>

      <FactGroup title="Friends">
        <Fact label="Shares shifts with">{number(stats.sharesTheirShiftsWith)}</Fact>
        <Fact label="Sees shifts from">{number(stats.seesShiftsFrom)}</Fact>
        <Fact label="Messages in last 30 days">{number(stats.messagesLast30Days)}</Fact>
      </FactGroup>

      <FactGroup title="Support">
        <Fact label="Feedback sent">{number(stats.feedbackCount)}</Fact>
        <Fact label="Reports filed">{number(stats.reportsFiled)}</Fact>
        <Fact label="Reports against them">
          <span className={cn(stats.reportsReceived > 0 && "text-danger")}>{number(stats.reportsReceived)}</span>
        </Fact>
      </FactGroup>

      {app && (
        <>
          <FactGroup title="App" footer="From the latest time the user opened the app. Opens and active days are counted from the first recorded open.">
            <Fact label="Last opened">{relativeTime(app.lastActiveAt)}</Fact>
            <Fact label="Version">{version(app.appVersion, app.buildNumber)}</Fact>
            {version(app.previousAppVersion, app.previousBuildNumber) && <Fact label="Updated from">{version(app.previousAppVersion, app.previousBuildNumber)}</Fact>}
            <Fact label="Device">{app.deviceModel}</Fact>
            <Fact label="System">{app.osVersion}</Fact>
            <Fact label="App language">{app.appLanguage}</Fact>
            <Fact label="Locale">{app.locale}</Fact>
            <Fact label="Time zone">{app.timeZone}</Fact>
            <Fact label="Opens">{number(app.openCount)}</Fact>
            {app.activeDays !== null && app.activeDays !== undefined && <Fact label="Active days">{number(app.activeDays)}</Fact>}
            <Fact label="First recorded open">{dayText(app.firstActiveAt)}</Fact>
          </FactGroup>
          <FactGroup title="Settings">
            <Fact label="Notifications">{label(app.notificationPermission)}</Fact>
            <Fact label="Background refresh">{label(app.backgroundRefresh)}</Fact>
            <Fact label="Widgets">{app.widgetKinds ? (app.widgetKinds.length ? app.widgetKinds.join(", ") : "None") : null}</Fact>
            <Fact label="Appearance">{label(app.appearance)}</Fact>
            <Fact label="Text size">{app.textSize}</Fact>
            <Fact label="Reduce Motion">{app.reduceMotion === null || app.reduceMotion === undefined ? null : app.reduceMotion ? "On" : "Off"}</Fact>
          </FactGroup>
        </>
      )}

      <section className="mb-6">
        <GroupHeader>Devices</GroupHeader>
        <div className="grouped-separators overflow-hidden rounded-lg bg-surface shadow-subtle">
          {stats.devices.length === 0 && <p className="px-4 py-3 text-footnote text-text-2">No registered devices, so broadcasts can't reach this user.</p>}
          {stats.devices.map((device) => (
            <div key={device.id} className="flex min-h-12 items-center justify-between gap-4 px-4 py-2.5 wrap-anywhere tabular-nums">
              <div className="min-w-0">
                <p className="text-body text-text">{[device.platform === "ios" ? "iOS" : device.platform, device.appVersion].filter(Boolean).join(" · ")}</p>
                {device.timeZone && <p className="text-footnote text-text-2">{device.timeZone}</p>}
              </div>
              <p className="shrink-0 text-body text-text-2 tabular-nums">{relativeTime(device.lastSeenAt)}</p>
            </div>
          ))}
        </div>
        {stats.devices.length > 0 && <p className="mt-1.5 px-4 text-footnote text-text-3">Devices registered for push notifications, with the app version and when each was last seen.</p>}
      </section>
    </>
  );
}

type Rule = { days: number[]; from: string; to: string; rate?: number; percent?: number };
const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** "Mon–Fri", "Sat, Sun", or "Every day". */
function daysText(days: number[], holidays = false) {
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  let text: string;
  if (sorted.length === 7) text = "Every day";
  else if (sorted.length > 2 && sorted.every((d, i) => i === 0 || d === sorted[i - 1] + 1)) text = `${DAY_NAMES[sorted[0] - 1]}–${DAY_NAMES[sorted[sorted.length - 1] - 1]}`;
  else text = sorted.map((d) => DAY_NAMES[d - 1]).join(", ");
  return holidays ? `${text}, holidays` : text;
}

const pct = (value: number) => `${new Intl.NumberFormat("en", { maximumFractionDigits: 2 }).format(value)}%`;

function RuleRow({ days, time, value }: { days: string; time: string; value: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1.5 text-footnote wrap-anywhere">
      <span className="min-w-0 grow basis-20 text-text-2">{days}</span>
      <span className="tabular-nums text-text-2">{time}</span>
      <span className="ms-auto min-w-20 text-end font-medium tabular-nums text-link">{value}</span>
    </div>
  );
}

type Job = AdminWageSetup["jobs"][number];
type Snapshot = AdminWageSetup["snapshots"][number];

function payPeriodText(period: unknown): string {
  const p = period as { type?: string; startDay?: number; payoutMonthOffset?: number; anchorEnd?: string; payoutDelayDays?: number } | null | undefined;
  if (p?.type === "monthly") return `Monthly from day ${p.startDay}, paid ${p.payoutMonthOffset === 0 ? "the same month" : "the month after"}`;
  if (p?.type === "biweekly") return `Every 2 weeks, one ends ${p.anchorEnd}, paid ${p.payoutDelayDays} days later`;
  return "Calendar month, paid the month after";
}

const monthName = (m: number) => new Intl.DateTimeFormat("en", { month: "long" }).format(new Date(2000, (m - 1) % 12, 1));
const startText = (s: Snapshot) => (s.from_date ? `From ${dayText(s.from_date)}` : "From the start");

function SnapshotFacts({ snapshot, currency }: { snapshot: Snapshot; currency: string }) {
  const overtime = snapshot.overtime as { enabled?: boolean; weeklyThresholdHours?: number; rules?: (Rule & { appliesOnHolidays?: boolean })[] } | null;
  const supplements = supplementRates((snapshot.supplements as { rules?: SupplementRule[] } | null)?.rules ?? []);
  const taxOn = snapshot.tax_enabled ?? false;
  const breakOn = snapshot.break_enabled ?? true;
  const method = snapshot.break_method ?? "proportional";
  const methodText = { proportional: "proportional", base_only: "from base pay first", end_of_shift: "from end of shift", fixed_offset: "at a set time", none: "none" }[method];
  const offset = method === "fixed_offset" ? `, starting ${snapshot.break_offset_minutes ?? "?"} min after the shift starts` : "";
  const hours = new Intl.NumberFormat("en", { maximumFractionDigits: 2 }).format(snapshot.break_threshold_hours ?? 5.5);
  return (
    <>
      <Fact label="Hourly wage">{formatMoney(snapshot.hourly_wage, currency, { decimals: true })}</Fact>
      <Fact label="Wage source">{snapshot.tariff_type_id ? (snapshot.wage_level !== undefined ? `${snapshot.tariff_type_id}, level ${snapshot.wage_level}` : snapshot.tariff_type_id) : "Custom wage"}</Fact>
      <Fact label="Tax">{taxOn ? pct(snapshot.tax_percentage ?? 0) : "Off"}</Fact>
      <Fact label="Break">{breakOn && method !== "none" ? `${snapshot.break_deduction_minutes ?? 30} min over ${hours} h, ${methodText}${offset}` : "Off"}</Fact>
      <Fact label="Overtime">{overtime?.enabled ? `Over ${new Intl.NumberFormat("en", { maximumFractionDigits: 2 }).format(overtime.weeklyThresholdHours ?? 0)} h a week` : "Off"}</Fact>
      {overtime?.enabled && (overtime.rules ?? []).length > 0 && (
        <div className="px-4 py-1">
          {(overtime.rules ?? []).map((rule, i) => (
            <RuleRow key={i} days={daysText(rule.days, rule.appliesOnHolidays)} time={`${rule.from} - ${endTimeText(rule.to)}`} value={`+${pct(rule.percent ?? 0)}`} />
          ))}
        </div>
      )}
      <div className="px-4 py-2">
        <p className="text-body text-text">Supplements</p>
        {supplements.length === 0 ? (
          <p className="text-footnote text-text-2">None</p>
        ) : (
          supplements.map((rate, i) => <SupplementRateRow key={i} rate={rate} currency={currency} style="admin" />)
        )}
      </div>
    </>
  );
}

function JobWage({ job, snapshots, settings }: { job: Job; snapshots: Snapshot[]; settings: AdminWageSetup["settings"] }) {
  const today = localDate();
  const current = [...snapshots].reverse().find((s) => (s.from_date ?? "") <= today) ?? snapshots[0];
  const payrollDay = job.payroll_day ?? settings?.payrollDay ?? null;
  const goal = job.monthly_goal ?? settings?.monthlyGoal ?? null;
  const halfTax = job.half_tax_month ?? settings?.halfTaxMonth ?? null;
  const biweekly = (job.pay_period as { type?: string } | null | undefined)?.type === "biweekly";
  const others = snapshots.filter((s) => s.id !== current?.id).reverse();
  return (
    <FactGroup
      title={
        <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 wrap-anywhere">
          Wage setup <span className="font-semibold text-text normal-case">{job.name}</span>
          {job.is_default && <span className="normal-case">Default</span>}
        </span>
      }
    >
      <Fact label="Pay period">{payPeriodText(job.pay_period)}</Fact>
      {!biweekly && <Fact label="Payday">{payrollDay !== null ? `Day ${payrollDay}` : "Not set"}</Fact>}
      <Fact label="Monthly goal">{goal !== null ? formatMoney(goal, job.currency) : "None"}</Fact>
      <Fact label="Half tax month">{halfTax !== null ? monthName(halfTax) : "Off"}</Fact>
      {current ? (
        <>
          {snapshots.length > 1 && <Fact label="Current wage">{startText(current)}</Fact>}
          <SnapshotFacts snapshot={current} currency={job.currency} />
          {others.length > 0 && <p className="px-4 pt-2 text-footnote text-text-2">Wage history</p>}
          {others.map((s) => (
            <Disclosure
              key={s.id}
              className="min-h-12 px-4 py-2 text-body wrap-anywhere text-text tabular-nums"
              summary={
                <>
                  <span className="min-w-0 flex-1">{startText(s)}</span>
                  <span className="max-w-[45%] text-end text-text-2 tabular-nums">{formatMoney(s.hourly_wage, job.currency, { decimals: true })}</span>
                </>
              }
            >
              <div className="pb-2">
                <SnapshotFacts snapshot={s} currency={job.currency} />
              </div>
            </Disclosure>
          ))}
        </>
      ) : (
        <Fact label="Hourly wage">Not set</Fact>
      )}
    </FactGroup>
  );
}

/** AdminUserWageSetupSections: read-only pay configuration, one section per job. */
export function WageSetupSections({ setup }: { setup: AdminWageSetup }) {
  return (
    <>
      {setup.jobs.length === 0 && (
        <FactGroup title="Wage setup">
          <p className="px-4 py-3 text-footnote text-text-2">No jobs or wages set up.</p>
        </FactGroup>
      )}
      {setup.jobs.map((job) => (
        <JobWage key={job.id} job={job} snapshots={setup.snapshots.filter((s) => s.job_id === job.id)} settings={setup.settings} />
      ))}
      {setup.adjustments.length > 0 && (
        <FactGroup title="Payroll adjustments">
          {setup.adjustments.map((a) => (
            <div key={a.id} className="flex items-center justify-between gap-4 px-4 py-2.5 wrap-anywhere tabular-nums">
              <div className="min-w-0">
                <p className="text-body text-text">{a.description}</p>
                <p className="text-footnote text-text-2">{[humanize(a.category), `paid ${dayText(a.payout_date)}`].join(" · ")}</p>
              </div>
              <p className="max-w-[45%] shrink-0 text-end text-body text-text-2 tabular-nums">{formatMoney(a.amount, a.currency, { decimals: true })}</p>
            </div>
          ))}
        </FactGroup>
      )}
    </>
  );
}
