import { api } from "@convex/_generated/api";
import { useConvex } from "convex/react";
import { type FunctionArgs, type FunctionReference, type FunctionReturnType, getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import { useEffect, useState } from "react";
import { errorMessage } from "@/data/errors";

/** Matches `SUPERADMIN_USER_ID` in backend/convex/admin.ts: only this account grants or revokes admin. */
export const SUPERADMIN_USER_ID = "032d8c2a-9af6-4777-99f0-24e2c4058bf3";

type Ret<F extends FunctionReference<"query" | "action">> = FunctionReturnType<F>;
export type AdminStatsPage = Ret<typeof api.adminStats.overview>;
export type AdminStatDetail = Ret<typeof api.adminStats.detail>;
export type AdminUsersPage = Ret<typeof api.admin.listUsers>;
export type AdminUser = AdminUsersPage["users"][number];
export type AdminUserStats = Ret<typeof api.admin.userStats>;
export type AdminWageSetup = Ret<typeof api.admin.userWageSetup>;
export type AdminFeedback = Ret<typeof api.admin.feedback>["feedback"][number];
export type AdminReport = Ret<typeof api.admin.reports>["reports"][number];
export type AdminReportStatus = AdminReport["status"];
export type AdminShare = NonNullable<Ret<typeof api.admin.shares>["shares"]>[number];
export type AdminAuditEntry = NonNullable<Ret<typeof api.admin.auditLog>["entries"]>[number];
export type AdminBroadcast = Ret<typeof api.admin.broadcastHistory>["broadcasts"][number];

type Read<F extends FunctionReference<"query" | "action">> = { data?: Ret<F>; error?: unknown; loading: boolean; latest?: Ret<F> };

/**
 * A query that runs once and again when `refresh` changes, not a live subscription: the
 * user list, stats and user detail scan whole tables, so they must not rerun on every write.
 * Pass `null` as `args` to wait. `latest` is the last answer, kept while a new one loads or fails,
 * for screens that keep showing it rather than blank out. Convex can't tell a query from an action
 * by its reference, so say `"action"` for one.
 */
export function useRead<F extends FunctionReference<"query">>(fn: F, args: FunctionArgs<F> | null, refresh?: number): Read<F>;
export function useRead<F extends FunctionReference<"action">>(fn: F, args: FunctionArgs<F> | null, refresh: number, kind: "action"): Read<F>;
export function useRead<F extends FunctionReference<"query" | "action">>(fn: F, args: FunctionArgs<F> | null, refresh = 0, kind: "query" | "action" = "query"): Read<F> {
  const convex = useConvex();
  const key = JSON.stringify([getFunctionName(fn), args, refresh]);
  const [state, setState] = useState<{ key: string; data?: Ret<F>; error?: unknown; latest?: Ret<F> }>({ key: "" });
  useEffect(() => {
    if (args === null) return;
    let alive = true;
    const answer: Promise<Ret<F>> =
      kind === "action" ? convex.action(fn as FunctionReference<"action">, args) : convex.query(fn as FunctionReference<"query">, args);
    answer.then(
      (data) => alive && setState({ key, data, latest: data }),
      (error) => alive && setState((prev) => ({ key, error, latest: prev.latest })),
    );
    return () => {
      alive = false;
    };
    // `key` carries fn, args and refresh.
  }, [convex, key]);
  const settled = state.key === key;
  return {
    data: settled ? state.data : undefined,
    error: settled ? state.error : undefined,
    loading: args !== null && !settled,
    latest: state.latest,
  };
}

/**
 * Admin screens are English only and iOS shows the server's own message, so unlike the rest
 * of the app this reads `message` from a ConvexError.
 */
export function adminError(error: unknown): string {
  if (error instanceof ConvexError) {
    const data = error.data as unknown;
    if (typeof data === "string") return data;
    if (data && typeof data === "object" && typeof (data as { message?: unknown }).message === "string") {
      return (data as { message: string }).message;
    }
  }
  if (error instanceof Error && error.message && !/Server Error|Uncaught/.test(error.message)) return error.message;
  return errorMessage(error);
}

type ActionResult = { success: boolean; message?: string; error?: string };

/** Unwraps the `{ success, message?, error? }` answer of the admin mutations, like AdminAPI.write. */
export async function ensureSuccess(result: Promise<ActionResult>): Promise<void> {
  const answer = await result;
  if (!answer.success) throw new Error(answer.error ?? answer.message ?? "The server rejected the action");
}

/** "shift_share_created" becomes "Shift share created". */
export const humanize = (text: string) => {
  const words = text.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export const blank = (text: string | null | undefined) => (text && text.trim() !== "" ? text : null);

export const userDisplayName = (u: { name?: string | null; email?: string | null; id: string }) =>
  blank(u.name) ?? blank(u.email) ?? u.id.slice(0, 8);

export function userContact(u: { name?: string | null; email?: string | null; id: string }) {
  const contact = blank(u.email);
  return contact !== null && contact !== userDisplayName(u) ? contact : null;
}

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 31_536_000],
  ["month", 2_592_000],
  ["week", 604_800],
  ["day", 86_400],
  ["hour", 3600],
  ["minute", 60],
  ["second", 1],
];

/** "3 hours ago", or a dash when the date is missing. */
export function relativeTime(iso: string | null | undefined): string {
  const at = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(at)) return "–";
  const seconds = Math.round((at - Date.now()) / 1000);
  for (const [unit, size] of STEPS) {
    if (Math.abs(seconds) >= size || unit === "second") return relative.format(Math.round(seconds / size), unit);
  }
  return "–";
}

const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const dateTimeFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** An ISO timestamp or a plain date ("2026-09-28") as "28 Sept 2026". */
export function dayText(value: string | null | undefined): string {
  if (!value) return "–";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value);
  return Number.isNaN(date.getTime()) ? "–" : dayFormat.format(date);
}

export const dateTimeText = (iso: string | null | undefined) => {
  const date = iso ? new Date(iso) : null;
  return date === null || Number.isNaN(date.getTime()) ? "–" : dateTimeFormat.format(date);
};

export const number = (value: number | null | undefined) => (value === null || value === undefined ? "–" : new Intl.NumberFormat("en").format(value));

/** The admin's own zone, so days and weeks in stats follow it (AdminAPI.stats). */
export const localTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
