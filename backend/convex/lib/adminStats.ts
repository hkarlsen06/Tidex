import type { Doc, TableNames } from "../_generated/dataModel";
import { SUPERADMIN_USER_ID } from "./auth";
import { deviceName } from "./deviceNames";
import { addDays, isoWeekday, zonedInstant, zonedISODate, zonedWallClock } from "./shared/payroll/dates";

// The numbers on the admin Stats page, and what each one opens. Everything here is pure: adminStats.ts
// reads the rows and this turns them into the page.
//
// Two rules keep the page readable. Each section says once which people and which days it counts, and
// everything in it uses exactly that. And a number is always the length of the list it opens, so the
// two can't disagree.

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/** The columns each table is read with. Message text, notes and tokens stay in the database. */
export const FIELDS = {
  users: ["id", "created_at", "finished_onboarding", "providers", "email", "left_out_of_stats"],
  user_app_activity: [
    "user_id", "first_active_at", "last_active_at", "active_days", "app_version", "build_number", "previous_build_number", "os_version", "device_model",
    "time_zone", "app_language", "notification_permission", "widget_kinds", "appearance",
  ],
  app_activity_hours: ["hour", "user_id"],
  user_shifts: ["user_id", "shift_date", "start_time", "end_time", "created_at", "deleted_at"],
  recurring_shifts: ["user_id", "created_at", "deleted_at"],
  jobs: ["id", "user_id", "currency", "archived_at", "deleted_at"],
  wage_snapshots: ["user_id", "job_id", "from_date", "hourly_wage", "tariff_type_id", "tax_enabled", "deleted_at"],
  notification_preferences: ["user_id", "shift_reminders_enabled"],
  calendar_subscription_tokens: ["user_id", "revoked_at", "last_used_at"],
  shift_shares: ["owner_id", "viewer_id", "blocked_by_user_id", "created_at"],
  user_blocks: ["blocker_id", "blocked_id"],
  messages: ["sender_user_id", "message_type", "created_at", "deleted_at"],
  payroll_adjustments: ["user_id", "deleted_at"],
  events: ["user_id", "deleted_at"],
  onboarding_preauth_steps: ["install_id", "step", "reached_at", "platform"],
  live_activity_deliveries: ["push_device_id", "status", "last_error", "created_at"],
  push_devices: ["id", "user_id"],
} as const satisfies { [T in TableNames]?: readonly (keyof Doc<T>)[] };

/**
 * Whether an account is a test or a joke, so the stats don't count it. The developer never counts, and
 * an address with a "+" is a test account unless an admin says otherwise.
 */
export const isLeftOutOfStats = (u: Pick<Doc<"users">, "id" | "email" | "left_out_of_stats">) =>
  u.id === SUPERADMIN_USER_ID || (u.left_out_of_stats ?? isTestAddress(u.email));
export const isTestAddress = (email: string | undefined) => email?.includes("+") === true;

export type StatsTable = keyof typeof FIELDS;
export type Row<T extends StatsTable> = Pick<Doc<T>, (typeof FIELDS)[T][number] & keyof Doc<T>>;
export type StatsRows = { [T in StatsTable]: Row<T>[] };

/** Rows that are looked up by time instead of read whole. */
export type RecentRows = {
  /** Sign-in warnings and errors from the last 7 days. */
  signIn: { user_id?: string; install_id?: string; event_type: string; app_version?: string; build_number?: string; occurred_at: string }[];
  /** Pushes that failed in the last 7 days. */
  failedPushes: { recipient_id: string; notification_type: string; error_message?: string; created_at: string }[];
  /** When people deleted their own account, over the last 30 days. */
  deletions: string[];
};

type Point = { label: string; value: number };
export type Chart = { title: string; points: Point[] };
/** `share` is 0 to 1. `text` is what the row shows at its end. `key` opens the stat behind it. */
export type Bar = { key: string | null; label: string; text: string; share: number };
export type Metric = {
  key: string;
  label: string;
  value: string;
  /** The same count for the period before, such as "from 72". */
  change: { text: string; direction: "up" | "down" | "flat" } | null;
  trend: number[] | null;
};
export type Alert = { key: string; title: string; detail: string; value: string };
export type Item =
  | { kind: "metrics"; metrics: Metric[] }
  | { kind: "alerts"; alerts: Alert[] }
  | { kind: "bars"; title: string | null; bars: Bar[] }
  | { kind: "columns"; title: string; note: string | null; columns: { key: string | null; label: string; value: number; text: string }[] }
  | { kind: "answers"; answers: { key: string; label: string; value: string; share: string | null }[] };
export type Section = { title: string; base: string; items: Item[] };
export type Overview = { generatedAt: string; sections: Section[] };

type Person = { id: string; note: string | null };
export type Detail = {
  title: string;
  value: string;
  /** Who and when the number counts. */
  base: string;
  /** How it is counted, when the title doesn't already say. */
  explanation: string | null;
  chart: Chart | null;
  bars: { title: string; bars: Bar[] }[];
  people: { title: string; people: Person[] }[];
};

export const PERIODS = { 7: "7 days", 30: "30 days", 84: "12 weeks" } as const;
export type PeriodDays = keyof typeof PERIODS;

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
const num = (n: number) => n.toLocaleString("en");
const pct = (part: number, whole: number) => (whole === 0 ? "–" : `${Math.round((100 * part) / whole)}%`);
const ratio = (part: number, whole: number) => (whole === 0 ? 0 : part / whole);
const live = <T extends { deleted_at?: string }>(rows: T[]) => rows.filter((r) => r.deleted_at === undefined);

function median(values: number[]) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function countBy<T>(rows: T[], key: (row: T) => string | undefined) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const k = key(row);
    if (k !== undefined) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return counts;
}

const ranked = (counts: Map<string, number>) => [...counts].sort(([la, a], [lb, b]) => b - a || la.localeCompare(lb));

/** Shift length in hours, start to end. An end at or before the start is the next day. */
function shiftHours(s: { start_time: string; end_time: string }) {
  const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const length = minutes(s.end_time) - minutes(s.start_time);
  return (length <= 0 ? length + 1440 : length) / 60;
}

const EVENTS: Record<string, string> = {
  forced_unauthenticated: "Signed out by the app",
  session_fetch_failed: "Session could not load",
  initial_session_missing: "No session at launch",
  initial_session_check_failed: "Session check failed at launch",
  initial_session_timeout: "Session took too long at launch",
  foreground_session_failed: "Session failed on return to the app",
  token_refresh_failed: "Token refresh failed",
  revoked_session_detected: "Session was revoked",
};
const humanize = (code: string) => {
  const words = code.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const NOT_REPORTED = "Not reported";

function languageName(code: string | undefined) {
  if (code === undefined) return undefined;
  try {
    return new Intl.DisplayNames("en", { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function buildStats(all: StatsRows, recent: RecentRows, options: { adminId: string; days: PeriodDays; timeZone: string; now: number }) {
  const { adminId, days, timeZone, now } = options;
  const details = new Map<string, Detail>();

  // ---- Time ----
  const iso = (ms: number) => new Date(ms).toISOString();
  const today = zonedISODate(new Date(now), timeZone);
  const dayStart = (date: string) => {
    const [y, m, d] = date.split("-").map(Number);
    return zonedInstant(timeZone, y!, m!, d!).getTime();
  };
  const startDate = addDays(today, 1 - days);
  const start = iso(dayStart(startDate));
  // The period before ends at the same time of day, so a day that has only begun isn't compared with a whole one.
  const beforeStartDate = addDays(startDate, -days);
  const beforeStart = iso(dayStart(beforeStartDate));
  const beforeEnd = iso(now - days * DAY_MS);
  const ago = (n: number) => iso(now - n * DAY_MS);
  const inPeriod = (at: string | undefined): at is string => at !== undefined && at >= start;
  const inBefore = (at: string | undefined): at is string => at !== undefined && at >= beforeStart && at < beforeEnd;
  const last = `the last ${PERIODS[days]}`;
  const before = `the ${PERIODS[days]} before`;
  const dayLabel = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const sinceText = (at: string) => {
    const d = Math.floor((now - Date.parse(at)) / DAY_MS);
    return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
  };

  /** Buckets from `from` to today, `size` days each. `count` turns the rows of a bucket into its value. */
  function chart<T>(title: string, rows: T[], at: (row: T) => string | undefined, count = (inBucket: T[]) => inBucket.length, length: number = days, size = days === 84 ? 7 : 1): Chart {
    const first = addDays(today, 1 - length);
    const starts = Array.from({ length: length / size }, (_, i) => addDays(first, i * size));
    const edges = starts.map((d) => iso(dayStart(d)));
    const buckets: T[][] = starts.map(() => []);
    for (const row of rows) {
      const time = at(row);
      if (time === undefined || time < edges[0]!) continue;
      let i = edges.length - 1;
      while (edges[i]! > time) i--;
      buckets[i]!.push(row);
    }
    return { title, points: starts.map((d, i) => ({ label: dayLabel(d), value: count(buckets[i]!) })) };
  }
  const per = days === 84 ? "per week" : "per day";
  const distinct = <T>(key: (row: T) => string) => (rows: T[]) => new Set(rows.map(key)).size;
  const trend = (c: Chart) => c.points.map((p) => p.value);
  const change = (value: number, previous: number): Metric["change"] => ({
    text: value === previous ? "same as before" : `from ${num(previous)}`,
    direction: value === previous ? "flat" : value > previous ? "up" : "down",
  });

  // ---- Rows, without the admin who is looking and the accounts left out ----
  const notCounted = all.users.filter((u) => u.id === adminId || isLeftOutOfStats(u));
  const leftOut = new Set([adminId, ...notCounted.map((u) => u.id)]);
  const mine = <T extends { user_id: string }>(rows: T[]) => rows.filter((r) => !leftOut.has(r.user_id));
  const users = all.users.filter((u) => !leftOut.has(u.id));
  const known = new Set(users.map((u) => u.id));
  const created = new Map(users.map((u) => [u.id, u.created_at]));
  const activity = new Map(mine(all.user_app_activity).filter((a) => known.has(a.user_id)).map((a) => [a.user_id, a]));
  const hours = mine(all.app_activity_hours);
  const allShifts = mine(all.user_shifts);
  const shifts = live(allShifts);
  /** When the app began to report opens, near the end of September 2026. */
  const recordedSince = [...activity.values()].map((a) => a.first_active_at).sort()[0] ?? iso(now);
  const lastOpen = (id: string) => activity.get(id)?.last_active_at;

  const people = (ids: Iterable<string>, note: (id: string) => string | null = () => null, order?: (id: string) => number | string): Person[] => {
    const list = [...new Set(ids)].filter((id) => known.has(id));
    const by = order ?? ((id: string) => lastOpen(id) ?? "");
    return list
      .map((id) => ({ id, by: by(id) }))
      .sort((a, b) => (a.by === b.by ? a.id.localeCompare(b.id) : a.by < b.by ? 1 : -1))
      .map(({ id }) => ({ id, note: note(id) }));
  };
  const opened = (id: string) => {
    const at = lastOpen(id);
    return at === undefined ? "Never opened the iPhone app" : `Opened ${sinceText(at)}`;
  };
  const joined = (id: string) => `Signed up ${sinceText(created.get(id)!)}`;
  const counted = (counts: Map<string, number>, one: string, many?: string) => ({
    note: (id: string) => plural(counts.get(id) ?? 0, one, many),
    order: (id: string) => counts.get(id) ?? 0,
  });

  const add = (key: string, detail: Partial<Detail> & Pick<Detail, "title" | "value" | "base">) => {
    details.set(key, { explanation: null, chart: null, bars: [], people: [], ...detail });
    return key;
  };

  /** The person in a "person date" key, which counts someone once per day. */
  const personOf = (day: string) => day.slice(0, day.indexOf(" "));

  // ---- 1. The headline ----
  const active = new Set([...activity.values()].filter((a) => inPeriod(a.last_active_at)).map((a) => a.user_id));
  const activeBase = `${plural(active.size, "person", "people")} who opened the iPhone app in ${last}`;
  // Hours are kept for 32 days, so only a week has a week before it to compare with.
  const HOURS_KEPT = 30;
  const openChart = chart(
    days === 84 ? "People per day, last 30 days" : "People per day",
    hours, (h) => h.hour, distinct((h) => h.user_id), Math.min(days, HOURS_KEPT), 1,
  );
  const opensBefore = new Set(hours.filter((h) => inBefore(h.hour)).map((h) => h.user_id)).size;
  const activeDaysIn = countBy(
    [...new Set(hours.filter((h) => inPeriod(h.hour)).map((h) => `${h.user_id} ${zonedISODate(new Date(h.hour), timeZone)}`))],
    personOf,
  );
  add("active", {
    title: "People who opened the app",
    value: num(active.size),
    base: `${pct(active.size, users.length)} of all ${num(users.length)} accounts, in ${last}`,
    explanation: "Counts the iPhone app. The web app does not report opens.",
    chart: openChart,
    people: [
      days === 84
        ? { title: "Last opened first", people: people(active, opened) }
        : { title: "Most days first", people: people(active, (id) => `Opened on ${plural(activeDaysIn.get(id) ?? 1, "day")}`, (id) => activeDaysIn.get(id) ?? 1) },
    ],
  });

  const newcomers = users.filter((u) => inPeriod(u.created_at));
  const newChart = chart(`New accounts ${per}`, users, (u) => u.created_at);
  const newBefore = users.filter((u) => inBefore(u.created_at)).length;
  const providerNames: Record<string, string> = { apple: "Apple", google: "Google", email: "Email", phone: "Phone" };
  const provider = (u: Row<"users">) => (u.providers?.[0] === undefined ? undefined : (providerNames[u.providers[0]] ?? u.providers[0]));
  add("new", {
    title: "New accounts",
    value: num(newcomers.length),
    base: `Accounts made in ${last}, ${num(newBefore)} in ${before}`,
    chart: newChart,
    bars: [
      {
        title: "Signed up with",
        bars: ranked(countBy(newcomers, (u) => provider(u) ?? "Unknown")).map(([label, n]) => ({
          key: null, label, text: `${num(n)} · ${pct(n, newcomers.length)}`, share: ratio(n, newcomers.length),
        })),
      },
    ],
    people: [{ title: "Newest first", people: people(newcomers.map((u) => u.id), joined, (id) => created.get(id)!) }],
  });

  const added = allShifts.filter((s) => inPeriod(s.created_at));
  const addedBefore = allShifts.filter((s) => inBefore(s.created_at));
  const addedBy = countBy(added, (s) => s.user_id);
  const adders = new Set(addedBy.keys());
  const addersBefore = new Set(addedBefore.map((s) => s.user_id)).size;
  const adderChart = chart(`People adding shifts ${per}`, allShifts, (s) => s.created_at, distinct((s) => s.user_id));
  const addedChart = chart(`Shifts added ${per}`, allShifts, (s) => s.created_at);
  const adderPeople = { title: "Most shifts first", people: people(adders, counted(addedBy, "shift").note, counted(addedBy, "shift").order) };
  add("adders", {
    title: "People adding shifts",
    value: num(adders.size),
    base: `Added at least one shift in ${last}, ${num(addersBefore)} in ${before}`,
    chart: adderChart,
    people: [adderPeople],
  });
  const topFive = [...addedBy.values()].sort((a, b) => b - a).slice(0, 5).reduce((sum, n) => sum + n, 0);
  add("shifts", {
    title: "Shifts added",
    value: num(added.length),
    base: `Saved in ${last}, ${num(addedBefore.length)} in ${before}`,
    explanation:
      `Includes shifts deleted again and imported calendars, so one person can add hundreds at once. ` +
      `The five who added most made ${pct(topFive, added.length)} of them. The middle person added ${num(Math.round(median([...addedBy.values()]) ?? 0))}.`,
    chart: addedChart,
    people: [adderPeople],
  });

  const headline: Section = {
    title: "At a glance",
    base: `${last.charAt(0).toUpperCase()}${last.slice(1)}, compared with ${before}`,
    items: [
      {
        kind: "metrics",
        metrics: [
          { key: "active", label: "Opened the app", value: num(active.size), change: days === 7 ? change(active.size, opensBefore) : null, trend: trend(openChart) },
          { key: "new", label: "New accounts", value: num(newcomers.length), change: change(newcomers.length, newBefore), trend: trend(newChart) },
          { key: "adders", label: "People adding shifts", value: num(adders.size), change: change(adders.size, addersBefore), trend: trend(adderChart) },
          { key: "shifts", label: "Shifts added", value: num(added.length), change: change(added.length, addedBefore.length), trend: trend(addedChart) },
        ],
      },
    ],
  };

  // ---- 2. Problems ----
  const alerts: Alert[] = [];
  const alert = (n: number, a: Alert) => {
    if (n > 0) alerts.push(a);
  };

  // Development builds report sign-in errors too, mostly signed out. A build is real once someone who
  // counts has opened it.
  const realBuilds = new Set([...activity.values()].flatMap((a) => [a.build_number, a.previous_build_number]));
  const signIn = recent.signIn.filter(
    (e) => (e.user_id === undefined || !leftOut.has(e.user_id)) && (e.build_number === undefined || realBuilds.has(e.build_number)),
  );
  const signInDevices = new Set(signIn.map((e) => e.install_id ?? e.user_id ?? ""));
  const signInPeople = countBy(signIn, (e) => e.user_id);
  const breakdownOf = <T>(title: string, rows: T[], label: (row: T) => string): Detail["bars"][number] => ({
    title,
    bars: ranked(countBy(rows, label)).slice(0, 10).map(([name, n]) => ({ key: null, label: name, text: `${num(n)} · ${pct(n, rows.length)}`, share: ratio(n, rows.length) })),
  });
  alert(signInDevices.size, {
    key: add("sign-in", {
      title: "Sign-in errors",
      value: num(signInDevices.size),
      base: `Devices with a sign-in warning or error in the last 7 days, ${plural(signIn.length, "report")} in all`,
      explanation: "The app sends these when it can't load a session or signs someone out itself. A device that was signed out often can't say who used it, so the list of people is shorter. Development builds are left out.",
      chart: chart("Reports per day", signIn, (e) => e.occurred_at, undefined, 7, 1),
      bars: [
        breakdownOf("What went wrong", signIn, (e) => EVENTS[e.event_type] ?? humanize(e.event_type)),
        breakdownOf("App version", signIn, (e) => e.app_version ?? NOT_REPORTED),
      ],
      people: [{ title: "Known people", people: people(signInPeople.keys(), counted(signInPeople, "report").note, counted(signInPeople, "report").order) }],
    }),
    title: "Sign-in errors",
    detail: "Devices, last 7 days",
    value: num(signInDevices.size),
  });

  const deviceOwner = new Map(mine(all.push_devices).map((d) => [d.id, d.user_id]));
  const activities = all.live_activity_deliveries.filter((d) => d.created_at >= ago(7) && deviceOwner.has(d.push_device_id));
  const failedActivities = activities.filter((d) => d.status === "failed" && !d.last_error?.startsWith("Superseded"));
  const failedActivityPeople = countBy(failedActivities, (d) => deviceOwner.get(d.push_device_id));
  alert(failedActivities.length, {
    key: add("live-activities", {
      title: "Live Activities that failed",
      value: num(failedActivities.length),
      base: `Of ${plural(activities.length, "Live Activity", "Live Activities")} the server tried to run in the last 7 days`,
      explanation: "\"No update token\" means the phone never confirmed that the Live Activity started, so the person probably saw nothing.",
      chart: chart("Failed per day", failedActivities, (d) => d.created_at, undefined, 7, 1),
      bars: [breakdownOf("Reason", failedActivities, (d) => d.last_error ?? NOT_REPORTED)],
      people: [{ title: "Most failures first", people: people(failedActivityPeople.keys(), counted(failedActivityPeople, "failure").note, counted(failedActivityPeople, "failure").order) }],
    }),
    title: "Live Activities that failed",
    detail: `Of ${num(activities.length)} tried, last 7 days`,
    value: num(failedActivities.length),
  });

  const failedPushes = recent.failedPushes.filter((p) => !leftOut.has(p.recipient_id));
  const failedPushPeople = countBy(failedPushes, (p) => p.recipient_id);
  alert(failedPushes.length, {
    key: add("failed-pushes", {
      title: "Notifications that failed",
      value: num(failedPushes.length),
      base: "Push notifications the server gave up on in the last 7 days",
      chart: chart("Failed per day", failedPushes, (p) => p.created_at, undefined, 7, 1),
      bars: [
        breakdownOf("Reason", failedPushes, (p) => p.error_message ?? NOT_REPORTED),
        breakdownOf("Kind", failedPushes, (p) => humanize(p.notification_type)),
      ],
      people: [{ title: "Most failures first", people: people(failedPushPeople.keys(), counted(failedPushPeople, "failure").note, counted(failedPushPeople, "failure").order) }],
    }),
    title: "Notifications that failed",
    detail: "Last 7 days",
    value: num(failedPushes.length),
  });

  const reminders = new Set(mine(all.notification_preferences).filter((p) => p.shift_reminders_enabled).map((p) => p.user_id));
  const remindersActive = [...activity.values()].filter((a) => a.last_active_at >= ago(30) && reminders.has(a.user_id));
  const silenced = remindersActive.filter((a) => a.notification_permission === "denied");
  alert(silenced.length, {
    key: add("silenced", {
      title: "Reminders that can't arrive",
      value: num(silenced.length),
      base: `Of ${plural(remindersActive.length, "person", "people")} with shift reminders on who opened the app in the last 30 days`,
      explanation: "Shift reminders are on in Tidex, but notifications are turned off for Tidex in iOS Settings. They expect a reminder and never get one.",
      people: [{ title: "Last opened first", people: people(silenced.map((a) => a.user_id), opened) }],
    }),
    title: "Reminders that can't arrive",
    detail: "Reminders on, but iOS blocks notifications",
    value: num(silenced.length),
  });

  const quiet = [...activity.values()].filter((a) => a.active_days >= 5 && a.last_active_at < ago(14) && a.last_active_at >= ago(60));
  alert(quiet.length, {
    key: add("quiet", {
      title: "Regulars who went quiet",
      value: num(quiet.length),
      base: "Opened the app on 5 days or more, then not once in the last 14 days",
      explanation: "Leaves out people who have been gone for more than 60 days.",
      people: [
        {
          title: "Most used first",
          people: people(
            quiet.map((a) => a.user_id),
            (id) => `Used it on ${plural(activity.get(id)!.active_days, "day")}, last ${sinceText(lastOpen(id)!)}`,
            (id) => activity.get(id)!.active_days,
          ),
        },
      ],
    }),
    title: "Regulars who went quiet",
    detail: "Used it 5+ days, gone for 14 or more",
    value: num(quiet.length),
  });

  alert(recent.deletions.length, {
    key: add("deleted", {
      title: "Deleted accounts",
      value: num(recent.deletions.length),
      base: "People who deleted their own account in the last 30 days",
      explanation: "Their data is gone, so there is nobody to list. No other number on this page includes them.",
      chart: chart("Per day", recent.deletions, (at) => at, undefined, 30, 1),
    }),
    title: "Deleted accounts",
    detail: "Last 30 days",
    value: num(recent.deletions.length),
  });
  const problems: Section = { title: "Worth a look", base: "Problems right now. Each line says what it counts.", items: [{ kind: "alerts", alerts }] };

  // ---- 3. First visits ----
  const installs = new Map<string, Map<string, Row<"onboarding_preauth_steps">>>();
  for (const step of all.onboarding_preauth_steps) {
    const steps = installs.get(step.install_id) ?? new Map();
    installs.set(step.install_id, steps.set(step.step, step));
  }
  const visits = [...installs.values()].filter((steps) => inPeriod(steps.get("welcome")?.reached_at));
  const visitSteps: [string, string, string[], string][] = [
    ["visit-demo", "Tried the demo shift", ["add_shift_simulator"], "Opened the screen where you can add a shift before signing up."],
    ["visit-demo-saved", "Saved a demo shift", ["demo_shift_added"], "Finished the demo shift instead of skipping it."],
    ["visit-sign-up", "Went on to sign up or log in", ["signup_screen", "login_screen"], "Reached the sign-up or the log-in screen. Not everyone who gets there finishes."],
  ];
  const platform = (steps: Map<string, Row<"onboarding_preauth_steps">>) => (steps.get("welcome")?.platform === "web" ? "Web" : "iPhone");
  const visitBase = `${plural(visits.length, "phone or browser", "phones and browsers")} that opened Tidex for the first time in ${last}`;
  const firstVisits: Section = {
    title: "First visits",
    base: visitBase,
    items: [
      {
        kind: "bars",
        title: null,
        bars: visitSteps.map(([key, label, steps, explanation]) => {
          const reached = visits.filter((v) => steps.some((s) => v.has(s)));
          const reachedBefore = [...installs.values()].filter((v) => inBefore(v.get("welcome")?.reached_at));
          add(key, {
            title: label,
            value: pct(reached.length, visits.length),
            base: `${num(reached.length)} of ${visitBase}`,
            explanation: `${explanation} ${reachedBefore.length === 0 ? "" : `In ${before} it was ${pct(reachedBefore.filter((v) => steps.some((s) => v.has(s))).length, reachedBefore.length)}. `}Nobody is signed in yet at this point, so there are no names.`,
            chart: chart(`First visits that got here, ${per}`, reached, (v) => v.get("welcome")!.reached_at),
            bars: [
              {
                title: "By platform",
                bars: ["iPhone", "Web"].flatMap((name) => {
                  const whole = visits.filter((v) => platform(v) === name).length;
                  const part = reached.filter((v) => platform(v) === name).length;
                  return whole === 0 ? [] : [{ key: null, label: name, text: `${num(part)} of ${num(whole)}`, share: ratio(part, whole) }];
                }),
              },
            ],
          });
          return { key, label, text: `${num(reached.length)} · ${pct(reached.length, visits.length)}`, share: ratio(reached.length, visits.length) };
        }),
      },
    ],
  };

  // ---- 4. New people ----
  const hasShift = new Set([...allShifts, ...mine(all.recurring_shifts)].map((s) => s.user_id));
  const newBase = `${plural(newcomers.length, "account")} made in ${last}`;
  const newSteps: [string, string, string, string, (u: Row<"users">) => boolean][] = [
    ["new-setup", "Finished setup", "Stopped during setup", "Got through the questions about job and pay.", (u) => u.finished_onboarding === true],
    ["new-shift", "Added a shift", "No shift yet", "Added at least one shift or recurring schedule, kept or deleted since.", (u) => hasShift.has(u.id)],
    ["new-back", "Came back another day", "Only used it one day", "Opened the iPhone app on two different days or more. Accounts made today haven't had the chance.", (u) => (activity.get(u.id)?.active_days ?? 0) >= 2],
  ];
  const newPeople: Section = {
    title: "New people",
    base: newBase,
    items: [
      {
        kind: "bars",
        title: null,
        bars: newSteps.map(([key, label, missing, explanation, test]) => {
          const did = newcomers.filter(test);
          const rest = newcomers.filter((u) => !test(u));
          const list = (rows: Row<"users">[]) => people(rows.map((u) => u.id), (id) => `${joined(id)} · ${opened(id)}`, (id) => created.get(id)!);
          const earlier = users.filter((u) => inBefore(u.created_at));
          add(key, {
            title: label,
            value: pct(did.length, newcomers.length),
            base: `${num(did.length)} of ${newBase}`,
            // Opens were not recorded before recordedSince, so an earlier period would look worse than it was.
            explanation: beforeStart < recordedSince ? explanation : `${explanation} Accounts from ${before} are at ${pct(earlier.filter(test).length, earlier.length)} today.`,
            people: [
              { title: missing, people: list(rest) },
              { title: label, people: list(did) },
            ],
          });
          return { key, label, text: `${num(did.length)} · ${pct(did.length, newcomers.length)}`, share: ratio(did.length, newcomers.length) };
        }),
      },
    ],
  };

  // ---- 5. Do they stay ----
  const recorded = users.filter((u) => u.created_at >= recordedSince && activity.has(u.id));
  // One group for the whole chart: accounts old enough to be judged at 30 days, and a week more to
  // come back. A group per column would let a later column stand higher than an earlier one.
  const LAST_STEP = 30;
  const GRACE = 7;
  const pool = recorded.filter((u) => u.created_at < ago(LAST_STEP + GRACE));
  const dateOf = (at: string) => dayLabel(zonedISODate(new Date(at), timeZone));
  const poolBase = `${plural(pool.length, "account")} made from ${dateOf(recordedSince)} to ${dateOf(ago(LAST_STEP + GRACE))}`;
  const stay = (pool.length === 0 ? [] : [1, 3, 7, 14, 21, LAST_STEP]).map((n) => {
    const stayed = (u: Row<"users">) => Date.parse(lastOpen(u.id)!) >= Date.parse(u.created_at) + n * DAY_MS;
    const here = pool.filter(stayed);
    const note = (id: string) => `${joined(id)} · ${opened(id)}`;
    return {
      key: add(`stay-${n}`, {
        title: `Still here after ${plural(n, "day")}`,
        value: pct(here.length, pool.length),
        base: `${num(here.length)} of ${poolBase}`,
        explanation: `Opened the iPhone app ${plural(n, "day")} or more after signing up. Newer accounts are left out until they have had time to come back.`,
        people: [
          { title: `Stopped before ${plural(n, "day")}`, people: people(pool.filter((u) => !stayed(u)).map((u) => u.id), note) },
          { title: "Still here", people: people(here.map((u) => u.id), note) },
        ],
      }),
      label: n === 1 ? "1 day" : String(n),
      value: Math.round(100 * ratio(here.length, pool.length)),
      text: pct(here.length, pool.length),
    };
  });
  const monthOf = (at: string) => zonedISODate(new Date(at), timeZone).slice(0, 7);
  const monthName = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - i);
    return d.toISOString().slice(0, 7);
  });
  const monthBars = months.flatMap((month) => {
    const cohort = users.filter((u) => monthOf(u.created_at) === month);
    if (cohort.length === 0) return [];
    const here = cohort.filter((u) => (lastOpen(u.id) ?? "") >= ago(30));
    const gone = cohort.filter((u) => (lastOpen(u.id) ?? "") < ago(30));
    return [
      {
        key: add(`month-${month}`, {
          title: `Signed up in ${monthName(month)}`,
          value: pct(here.length, cohort.length),
          base: `${num(here.length)} of the ${plural(cohort.length, "account")} made in ${monthName(month)} opened the app in the last 30 days`,
          people: [
            { title: "Still active", people: people(here.map((u) => u.id), opened) },
            { title: "Gone", people: people(gone.map((u) => u.id), opened) },
          ],
        }),
        label: monthName(month),
        text: `${num(here.length)} of ${num(cohort.length)}`,
        share: ratio(here.length, cohort.length),
      },
    ];
  });
  const staying: Section = {
    title: "Do they stay?",
    base: "The same whichever period is picked above",
    items: [
      ...(stay.length > 0 ? [{ kind: "columns" as const, title: "Still opening the app, days after signing up", note: poolBase, columns: stay }] : []),
      { kind: "bars", title: "Opened the app in the last 30 days, by the month they signed up", bars: monthBars },
    ],
  };

  // ---- 6. What people use ----
  const latestWage = new Map<string, Row<"wage_snapshots">>();
  const liveJobs = mine(all.jobs).filter((j) => j.deleted_at === undefined && j.archived_at === undefined);
  const liveJobIds = new Set(liveJobs.map((j) => j.id));
  for (const w of live(mine(all.wage_snapshots))) {
    if (!liveJobIds.has(w.job_id) || (w.from_date ?? "") > today) continue;
    const current = latestWage.get(w.job_id);
    if (current === undefined || (w.from_date ?? "") > (current.from_date ?? "")) latestWage.set(w.job_id, w);
  }
  const wages = [...latestWage.values()];
  const jobCounts = countBy(liveJobs, (j) => j.user_id);
  const blockedPairs = new Set(all.user_blocks.flatMap((b) => [`${b.blocker_id} ${b.blocked_id}`, `${b.blocked_id} ${b.blocker_id}`]));
  const shares = all.shift_shares.filter(
    (s) => !leftOut.has(s.owner_id) && !leftOut.has(s.viewer_id) && s.blocked_by_user_id === undefined && !blockedPairs.has(`${s.owner_id} ${s.viewer_id}`),
  );
  const messages = live(all.messages).filter((m) => !leftOut.has(m.sender_user_id) && m.message_type === "user");
  const sent = messages.filter((m) => inPeriod(m.created_at));
  const sentBefore = messages.filter((m) => inBefore(m.created_at));
  const usage: [string, string, Iterable<string>, string | null][] = [
    ["shift", "Added a shift", adders, `At least one shift in ${last}.`],
    ["reminders", "Shift reminders", reminders, "Reminders are on in Tidex, whether or not iOS allows them."],
    ["tax", "Tax deduction", wages.filter((w) => w.tax_enabled).map((w) => w.user_id), "At least one current job has tax turned on."],
    ["jobs", "More than one job", [...jobCounts].filter(([, n]) => n > 1).map(([id]) => id), null],
    ["tariff", "Agreement pay", wages.filter((w) => w.tariff_type_id !== undefined).map((w) => w.user_id), "At least one current job is paid by a wage agreement instead of an own hourly wage."],
    ["friends", "Shares shifts with a friend", shares.flatMap((s) => [s.owner_id, s.viewer_id]), "Shares their own shifts or sees someone else's. Blocked pairs are left out."],
    ["chat", "Sent a message", sent.map((m) => m.sender_user_id), `At least one message in ${last}.`],
    ["feed", "Calendar feed", mine(all.calendar_subscription_tokens).filter((t) => t.revoked_at === undefined && t.last_used_at !== undefined).map((t) => t.user_id), "A calendar app has fetched their shifts at least once."],
    ["widgets", "Widgets", [...activity.values()].filter((a) => (a.widget_kinds?.length ?? 0) > 0).map((a) => a.user_id), "Has a Tidex widget on the Home or Lock Screen."],
    ["recurring", "Recurring schedule", live(mine(all.recurring_shifts)).map((r) => r.user_id), null],
    ["adjustments", "Pay adjustments", live(mine(all.payroll_adjustments)).map((r) => r.user_id), "Bonuses, back pay and corrections."],
    ["events", "Calendar events", live(mine(all.events)).map((r) => r.user_id), null],
  ];
  const usageBars = usage
    .map(([key, label, ids, explanation]) => {
      const using = new Set([...ids].filter((id) => active.has(id)));
      return {
        n: using.size,
        bar: {
          key: add(`use-${key}`, {
            title: label,
            value: pct(using.size, active.size),
            base: `${num(using.size)} of ${activeBase}`,
            explanation,
            people: [{ title: "Last opened first", people: people(using, opened) }],
          }),
          label,
          text: `${num(using.size)} · ${pct(using.size, active.size)}`,
          share: ratio(using.size, active.size),
        },
      };
    })
    .sort((a, b) => b.n - a.n)
    .map(({ bar }) => bar);
  const using: Section = { title: "What people use", base: activeBase, items: [{ kind: "bars", title: null, bars: usageBars }] };

  // ---- 7. Work and pay ----
  const worked = shifts.filter((s) => s.shift_date >= startDate && s.shift_date <= today);
  const workedBefore = shifts.filter((s) => s.shift_date >= beforeStartDate && s.shift_date < startDate);
  const hoursBy = new Map<string, number>();
  for (const s of worked) hoursBy.set(s.user_id, (hoursBy.get(s.user_id) ?? 0) + shiftHours(s));
  const sumHours = (rows: typeof shifts) => Math.round(rows.reduce((sum, s) => sum + shiftHours(s), 0));
  const totalHours = sumHours(worked);
  const totalBefore = sumHours(workedBefore);
  const workChart: Chart = chart(`Hours ${per}`, worked, (s) => iso(dayStart(s.shift_date)), (rows) => sumHours(rows));
  const workers = hoursBy.size;
  const workBase = `${plural(worked.length, "shift")} dated in ${last}, worked by ${plural(workers, "person", "people")}`;
  add("hours", {
    title: "Hours worked",
    value: num(totalHours),
    base: workBase,
    explanation: `${num(totalBefore)} in ${before}. Start to end, breaks included. Recurring schedules are left out.`,
    chart: workChart,
    people: [{ title: "Most hours first", people: people(hoursBy.keys(), (id) => plural(Math.round(hoursBy.get(id)!), "hour"), (id) => hoursBy.get(id)!) }],
  });
  const lengths = worked.map(shiftHours);
  const hourText = (h: number | null) => (h === null ? "–" : `${Math.floor(h)}h${Math.round((h % 1) * 60) > 0 ? ` ${Math.round((h % 1) * 60)}m` : ""}`);
  const lengthBand = (h: number) => (h < 4 ? "Under 4 hours" : h < 6 ? "4 to 6 hours" : h < 8 ? "6 to 8 hours" : h < 10 ? "8 to 10 hours" : "10 hours or more");
  const longest = new Map<string, number>();
  for (const s of worked) longest.set(s.user_id, Math.max(longest.get(s.user_id) ?? 0, shiftHours(s)));
  const bands = (order: string[], counts: Map<string, number>, whole: number): Bar[] =>
    order.map((label) => ({ key: null, label, text: `${num(counts.get(label) ?? 0)} · ${pct(counts.get(label) ?? 0, whole)}`, share: ratio(counts.get(label) ?? 0, whole) }));
  add("length", {
    title: "Typical shift",
    value: hourText(median(lengths)),
    base: `The middle one of ${workBase}`,
    explanation: "Half the shifts are longer and half are shorter. Start to end, breaks included.",
    bars: [{ title: "Shifts by length", bars: bands(["Under 4 hours", "4 to 6 hours", "6 to 8 hours", "8 to 10 hours", "10 hours or more"], countBy(lengths, lengthBand), lengths.length) }],
    people: [{ title: "Longest shift first", people: people(longest.keys(), (id) => `Longest ${hourText(longest.get(id)!)}`, (id) => longest.get(id)!) }],
  });
  const krJobs = new Set(liveJobs.filter((j) => j.currency === "kr").map((j) => j.id));
  const krWages = wages.filter((w) => krJobs.has(w.job_id) && hoursBy.has(w.user_id) && w.hourly_wage > 0).map((w) => w.hourly_wage);
  const wageBand = (w: number) => (w < 150 ? "Under 150 kr" : w < 180 ? "150 to 180 kr" : w < 210 ? "180 to 210 kr" : w < 240 ? "210 to 240 kr" : w < 300 ? "240 to 300 kr" : "300 kr or more");
  add("wage", {
    title: "Typical hourly wage",
    value: krWages.length === 0 ? "–" : `${num(Math.round(median(krWages)!))} kr`,
    base: `The middle one of ${plural(krWages.length, "job")} paid in kr, held by people who worked in ${last}`,
    explanation: "Base wage before supplements, overtime and tax. Norwegian, Swedish and Danish jobs can all use kr.",
    bars: [{ title: "Jobs by hourly wage", bars: bands(["Under 150 kr", "150 to 180 kr", "180 to 210 kr", "210 to 240 kr", "240 to 300 kr", "300 kr or more"], countBy(krWages, wageBand), krWages.length) }],
  });
  const weekdays = WEEKDAYS.map((label, i) => {
    const rows = worked.filter((s) => isoWeekday(s.shift_date) === i + 1);
    const by = countBy(rows, (s) => s.user_id);
    return {
      key: add(`weekday-${i + 1}`, {
        title: `Shifts on a ${["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][i]}`,
        value: num(rows.length),
        base: `${pct(rows.length, worked.length)} of ${workBase}`,
        people: [{ title: "Most shifts first", people: people(by.keys(), counted(by, "shift").note, counted(by, "shift").order) }],
      }),
      label,
      value: rows.length,
      text: num(rows.length),
    };
  });
  const work: Section = {
    title: "Work and pay",
    base: workBase,
    items: [
      {
        kind: "metrics",
        metrics: [
          { key: "hours", label: "Hours worked", value: num(totalHours), change: change(totalHours, totalBefore), trend: null },
          { key: "length", label: "Typical shift", value: hourText(median(lengths)), change: null, trend: null },
          { key: "wage", label: "Typical hourly wage", value: details.get("wage")!.value, change: null, trend: null },
        ],
      },
      { kind: "columns", title: "Shifts by weekday", note: null, columns: weekdays },
    ],
  };

  // ---- 8. Time of day ----
  const clockDays = Math.min(days, HOURS_KEPT);
  const clockStart = iso(dayStart(addDays(today, 1 - clockDays)));
  // Three hours to a column: eight are easy to tap on a phone, and 24 are not.
  const clock = Array.from({ length: 8 }, () => new Set<string>());
  for (const h of hours) {
    if (h.hour < clockStart || !known.has(h.user_id)) continue;
    const at = new Date(h.hour);
    clock[Math.floor(zonedWallClock(at, timeZone).hour / 3)]!.add(`${h.user_id} ${zonedISODate(at, timeZone)}`);
  }
  const clockText = (h: number) => `${String(h % 24).padStart(2, "0")}:00`;
  const clockPeople = new Set(clock.flatMap((band) => [...band].map(personOf))).size;
  const clockBase = `${plural(clockPeople, "person", "people")} who opened the iPhone app in the last ${clockDays} days, in your time zone`;
  const timeOfDay: Section = {
    title: "Time of day",
    base: clockBase,
    items: [
      {
        kind: "columns",
        title: "People who opened the app at that time",
        note: null,
        columns: clock.map((band, i) => {
          const h = i * 3;
          const by = countBy([...band], personOf);
          return {
            key: add(`hour-${h}`, {
              title: `Opened between ${clockText(h)} and ${clockText(h + 3)}`,
              value: num(by.size),
              base: `${pct(by.size, clockPeople)} of ${clockBase}`,
              explanation: "Each person counts once, however many days they opened it at this time.",
              people: [{ title: "Most days first", people: people(by.keys(), counted(by, "day").note, counted(by, "day").order) }],
            }),
            label: `${String(h).padStart(2, "0")}–${String(h + 3).padStart(2, "0")}`,
            value: by.size,
            text: num(by.size),
          };
        }),
      },
    ],
  };

  // ---- 9. Friends ----
  const sentBy = countBy(sent, (m) => m.sender_user_id);
  const chattersBefore = new Set(sentBefore.map((m) => m.sender_user_id)).size;
  const chatters = { title: "Most messages first", people: people(sentBy.keys(), counted(sentBy, "message").note, counted(sentBy, "message").order) };
  add("messages", {
    title: "Messages",
    value: num(sent.length),
    base: `Sent in ${last}, ${num(sentBefore.length)} in ${before}`,
    explanation: "Deleted messages are left out, and so are yours.",
    chart: chart(`Messages ${per}`, messages, (m) => m.created_at),
    people: [chatters],
  });
  add("chatters", {
    title: "People chatting",
    value: num(sentBy.size),
    base: `Sent at least one message in ${last}, ${num(chattersBefore)} in ${before}`,
    chart: chart(`People chatting ${per}`, messages, (m) => m.created_at, distinct((m) => m.sender_user_id)),
    people: [chatters],
  });
  const pairs = new Map<string, { ids: [string, string]; at: string }>();
  for (const s of shares) {
    const ids: [string, string] = s.owner_id < s.viewer_id ? [s.owner_id, s.viewer_id] : [s.viewer_id, s.owner_id];
    const current = pairs.get(ids.join(" "));
    if (current === undefined || s.created_at < current.at) pairs.set(ids.join(" "), { ids, at: s.created_at });
  }
  const friendships = [...pairs.values()];
  const newPairs = friendships.filter((p) => inPeriod(p.at));
  const pairsBefore = friendships.filter((p) => inBefore(p.at)).length;
  const pairsBy = countBy(newPairs.flatMap((p) => p.ids), (id) => id);
  add("friendships", {
    title: "New friends",
    value: num(newPairs.length),
    base: `Pairs who started sharing shifts in ${last}, ${num(pairsBefore)} in ${before}`,
    explanation: `${plural(friendships.length, "pair")} share shifts today. Pairs who stopped are gone from every count.`,
    chart: chart(`New pairs ${per}`, friendships, (p) => p.at),
    people: [{ title: "Most new friends first", people: people(pairsBy.keys(), counted(pairsBy, "new friend").note, counted(pairsBy, "new friend").order) }],
  });
  const friends: Section = {
    title: "Friends",
    base: `${last.charAt(0).toUpperCase()}${last.slice(1)}, compared with ${before}`,
    items: [
      {
        kind: "metrics",
        metrics: [
          { key: "messages", label: "Messages", value: num(sent.length), change: change(sent.length, sentBefore.length), trend: null },
          { key: "chatters", label: "People chatting", value: num(sentBy.size), change: change(sentBy.size, chattersBefore), trend: null },
          { key: "friendships", label: "New friends", value: num(newPairs.length), change: change(newPairs.length, pairsBefore), trend: null },
        ],
      },
    ],
  };

  // ---- 10. Phones and settings ----
  const permission: Record<string, string> = { authorized: "Allowed", denied: "Turned off", not_determined: "Not asked yet", provisional: "Delivered quietly" };
  const byId = new Map(users.map((u) => [u.id, u]));
  const jobCurrency = new Map([...liveJobs].reverse().map((j) => [j.user_id, j.currency]));
  type Activity = Row<"user_app_activity">;
  const questions: [string, string, (a: Activity) => string | undefined][] = [
    ["version", "App version", (a) => a.app_version],
    ["ios", "iOS version", (a) => a.os_version?.match(/^iOS [0-9]+/)?.[0]],
    ["phone", "Phone", (a) => deviceName(a.device_model)],
    ["language", "Language", (a) => languageName(a.app_language)],
    ["zone", "Time zone", (a) => a.time_zone?.split("/").at(-1)?.replaceAll("_", " ")],
    ["currency", "Currency", (a) => jobCurrency.get(a.user_id)],
    ["notifications", "Notifications", (a) => (a.notification_permission === undefined ? undefined : (permission[a.notification_permission] ?? humanize(a.notification_permission)))],
    ["appearance", "Appearance", (a) => (a.appearance === undefined ? undefined : humanize(a.appearance))],
    ["provider", "Signed up with", (a) => provider(byId.get(a.user_id)!)],
  ];
  const activeRows = [...active].map((id) => activity.get(id)!);
  const phones: Section = {
    title: "Phones and settings",
    base: `The most common answer among ${activeBase}`,
    items: [
      {
        kind: "answers",
        answers: questions.map(([key, label, read]) => {
          const answers = new Map<string, string[]>();
          for (const a of activeRows) {
            const answer = read(a) || NOT_REPORTED;
            answers.set(answer, [...(answers.get(answer) ?? []), a.user_id]);
          }
          const order = [...answers].sort(([la, a], [lb, b]) => b.length - a.length || la.localeCompare(lb));
          const top = order[0];
          add(`answer-${key}`, {
            title: label,
            value: top?.[0] ?? "–",
            base: `The most common among ${activeBase}`,
            bars: [
              {
                title: "All answers",
                bars: order.map(([answer, ids]) => ({
                  key: add(`answer-${key}-${answer}`, {
                    title: answer,
                    value: num(ids.length),
                    base: `${label}: ${pct(ids.length, active.size)} of ${activeBase}`,
                    people: [{ title: "Last opened first", people: people(ids, opened) }],
                  }),
                  label: answer,
                  text: `${num(ids.length)} · ${pct(ids.length, active.size)}`,
                  share: ratio(ids.length, active.size),
                })),
              },
            ],
          });
          return { key: `answer-${key}`, label, value: top?.[0] ?? "–", share: pct(top?.[1].length ?? 0, active.size) };
        }),
      },
    ],
  };

  // ---- 11. Who is left out ----
  const reasonLeftOut = (u: Row<"users">) => {
    if (u.id === adminId) return "You";
    if (u.id === SUPERADMIN_USER_ID) return "The developer";
    return u.left_out_of_stats === true ? "Left out by an admin" : "Test address, with a + in it";
  };
  const leftOutBase = "Test accounts, joke accounts and your own account";
  const outside: Section = {
    title: "Not counted",
    base: `${leftOutBase} are left out of everything above. So are sign-in errors from development builds.`,
    items: [
      {
        kind: "answers",
        answers: [
          {
            key: add("left-out", {
              title: "Accounts left out",
              value: num(notCounted.length),
              base: leftOutBase,
              explanation: "Open someone's page to leave them out or count them again.",
              people: [{ title: "Newest first", people: notCounted.sort((a, b) => b.created_at.localeCompare(a.created_at)).map((u) => ({ id: u.id, note: reasonLeftOut(u) })) }],
            }),
            label: "Accounts left out",
            value: num(notCounted.length),
            share: null,
          },
        ],
      },
    ],
  };

  const overview: Overview = {
    generatedAt: iso(now),
    sections: [headline, problems, firstVisits, newPeople, staying, using, work, timeOfDay, friends, phones, outside],
  };
  return { overview, details };
}
