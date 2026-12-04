// The web app's route for a push, as AppDeepLinkResolver.resolve(notificationUserInfo:)
// picks the iOS destination. Payloads with no destination open "/".

type Payload = Record<string, unknown>;

const str = (value: unknown) => (typeof value === "string" && value.trim() !== "" ? value.trim() : null);
const seg = encodeURIComponent;

function withQuery(path: string, params: Record<string, string | null | undefined>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const text = query.toString();
  return text === "" ? path : `${path}?${text}`;
}

function csv(values: string[] | null) {
  return values === null || values.length === 0 ? null : values.join(",");
}

function sharedShiftDates(data: Payload): string[] | null {
  const changes = Array.isArray(data.changes)
    ? data.changes.flatMap((c) => (c !== null && typeof c === "object" && str((c as Payload).shift_id) && str((c as Payload).op) && str((c as Payload).date) ? [str((c as Payload).date)!] : []))
    : [];
  if (changes.length > 0) return [...new Set(changes)];
  if (Array.isArray(data.shift_dates)) return data.shift_dates.flatMap((d) => (str(d) === null ? [] : [str(d)!]));
  const text = str(data.shift_dates);
  return text === null ? null : text.split(",").map((d) => d.trim()).filter((d) => d !== "");
}

const friend = (ownerId: string | null, dates: string[] | null = null) =>
  ownerId === null ? "/friends" : withQuery(`/friends/${seg(ownerId)}`, { dates: csv(dates) });

export function webRouteForPush(type: string, data: Payload): string {
  if (type === "smart_prompt" && str(data.date)) return withQuery("/add", { date: str(data.date) });
  if (type === "shift_reminder" && str(data.shift_date)) {
    return withQuery("/schedule", { dates: str(data.shift_date), shiftIds: str(data.shift_id), action: "highlight" });
  }
  if (type.startsWith("shared_shift_")) return friend(str(data.owner_id), sharedShiftDates(data));
  if (type === "share_started") return friend(str(data.owner_id));
  if (type === "feedback_responded") return "/settings/feedback";
  if (type === "feedback_submitted") return "/settings/admin?tab=feedback";
  if (["thread_message", "thread_screenshot", "thread_typing", "thread_reaction"].includes(type) && str(data.thread_id)) {
    return `/friends/chat/${seg(str(data.thread_id)!)}`;
  }
  const deeplink = str(data.deeplink);
  return deeplink === null ? "/" : (webRouteForDeepLink(deeplink) ?? "/");
}

const token = (s: string) => s.trim().toLowerCase().replace(/[- ]/g, "_");

function param(url: URL, name: string) {
  for (const [key, value] of url.searchParams) if (key.toLowerCase() === name.toLowerCase()) return value;
  return null;
}

function list(url: URL, name: string) {
  const value = param(url, name);
  if (value === null) return null;
  const values = value.split(",").map((v) => v.trim()).filter((v) => v !== "");
  return values.length === 0 ? null : values;
}

const settingsRoutes: Record<string, string> = {
  profile: "profile", account_profile: "profile", name: "profile",
  security: "security", mfa: "security", auth: "security", account_security: "security",
  notifications: "notifications", notification: "notifications", reminders: "notifications",
  appearance: "appearance", theme: "appearance", display: "appearance",
  recurring: "recurring", recurring_shift: "recurring", recurring_shifts: "recurring",
  calendar: "calendar-sync", calendar_sync: "calendar-sync", calendar_subscription: "calendar-sync",
  data: "data", export: "data", import: "data",
  feedback: "feedback", support: "feedback",
  admin: "admin",
};
const payTokens = new Set([
  "pay", "wage", "wages", "salary", "tax", "taxes", "workplace", "workplaces", "jobs", "job",
  "payroll", "payroll_adjustments", "adjustments", "wage_snapshots",
]);

/** A `tidex://` link (AppDeepLinkResolver.resolve(_:)) as a web route, or null. */
export function webRouteForDeepLink(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== "tidex:") return null;
  const segments = url.pathname.split("/").filter((s) => s !== "");
  switch (url.hostname.toLowerCase()) {
    case "sharing":
      if (segments.includes("manage")) return withQuery("/friends", { highlight: param(url, "highlight") });
      return friend(param(url, "user"), list(url, "dates"));
    case "shifts": {
      const shiftIds = list(url, "shiftIds") ?? list(url, "shift_ids") ?? list(url, "shiftId") ?? list(url, "shift_id");
      return withQuery("/schedule", {
        dates: csv(list(url, "dates")),
        shiftIds: csv(shiftIds),
        action: param(url, "action")?.toLowerCase() === "highlight" ? "highlight" : null,
      });
    }
    case "add":
    case "add-shift":
    case "add_shift":
      return withQuery("/add", { mode: param(url, "mode"), date: param(url, "date") });
    case "settings": {
      const raw = param(url, "destination") ?? param(url, "page") ?? param(url, "tab") ?? segments[0] ?? null;
      if (raw === null) return "/settings";
      const t = token(raw);
      if (payTokens.has(t)) {
        const jobId = param(url, "jobId") ?? param(url, "job_id");
        return jobId === null ? "/settings/jobs" : `/settings/jobs/${seg(jobId)}`;
      }
      return settingsRoutes[t] === undefined ? "/settings" : `/settings/${settingsRoutes[t]}`;
    }
    case "admin":
      return param(url, "tab")?.toLowerCase() === "reports"
        ? withQuery("/settings/admin", { tab: "reports", reportId: param(url, "reportId") })
        : "/settings/admin?tab=feedback";
    case "invite":
      return segments.length === 1 && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segments[0]!)
        ? `/invite/${segments[0]!.toLowerCase()}`
        : null;
    default:
      return null;
  }
}
