import { afterEach, expect, setSystemTime, test } from "bun:test";
import { recordAuthEvent } from "../convex/diagnostics";

afterEach(() => setSystemTime());

// Run the diagnostic mutation and real outbox enqueue together, replacing storage
// and the scheduler so no test can send a push.
function context() {
  const tables = {
    users: [{ id: "user-a", clerk_user_id: "clerk-a", role: "user" }],
    auth_diagnostic_events: [],
    anonymous_diagnostic_limits: [],
    notifications_outbox: [],
  };
  return {
    tables,
    auth: { getUserIdentity: async () => ({ subject: "clerk-a" }) },
    scheduler: { runAt: async () => {} },
    db: {
      query(table) {
        let rows = tables[table] ?? [];
        const index = {
          eq(field, value) { rows = rows.filter((row) => row[field] === value); return index; },
          gte(field, value) { rows = rows.filter((row) => row[field] >= value); return index; },
          lte(field, value) { rows = rows.filter((row) => row[field] <= value); return index; },
        };
        const query = {
          withIndex(_name, range) { range(index); return query; },
          order: (direction) => direction === "desc" ? rows.toReversed() : rows,
          take: async (limit) => rows.slice(0, limit),
          unique: async () => rows[0] ?? null,
          first: async () => rows[0] ?? null,
        };
        return query;
      },
      async insert(table, row) {
        const _id = `${table}-${tables[table].length}`;
        tables[table].push({ ...row, _id });
        return _id;
      },
      async get(id) {
        return Object.values(tables).flat().find((row) => row._id === id) ?? null;
      },
    },
  };
}

const warning = {
  event_type: "session_fetch_failed",
  severity: "warning",
  error_kind: "AuthSessionManagerError",
  error_message: "Session retrieval timed out",
};

const timeout = {
  ...warning,
  metadata: { install_id: "phone", app_lifecycle_state: "background", is_missing_session_error: false },
};
const lostConnection = {
  ...warning,
  error_kind: "NSURLError",
  error_message: "Mistet nettverksforbindelsen.",
  metadata: { install_id: "phone", app_lifecycle_state: "inactive", is_transient_network_error: true },
};

test("a burst of background failures stays in diagnostics until another attempt fails", async () => {
  const ctx = context();
  setSystemTime(new Date("2026-12-13T00:14:50Z"));
  await recordAuthEvent._handler(ctx, timeout);
  setSystemTime(new Date("2026-12-13T00:15:09Z"));
  await recordAuthEvent._handler(ctx, lostConnection);
  expect(ctx.tables.notifications_outbox).toHaveLength(0);

  setSystemTime(new Date("2026-12-13T00:15:10Z"));
  await recordAuthEvent._handler(ctx, lostConnection);
  await recordAuthEvent._handler(ctx, timeout);
  expect(ctx.tables.auth_diagnostic_events).toHaveLength(4);
  expect(ctx.tables.notifications_outbox.map((row) => row.data_payload.diagnostic_event_id))
    .toEqual([ctx.tables.auth_diagnostic_events[2].id]);

  await recordAuthEvent._handler(ctx, {
    ...lostConnection, metadata: { ...lostConnection.metadata, app_lifecycle_state: "active" },
  });
  expect(ctx.tables.notifications_outbox).toHaveLength(2);
});

test("background retries only count on the same account and install within 15 minutes", async () => {
  const ctx = context();
  setSystemTime(new Date("2026-12-13T00:00:00Z"));
  await recordAuthEvent._handler(ctx, timeout);
  setSystemTime(new Date("2026-12-13T00:05:00Z"));
  await recordAuthEvent._handler(ctx, { ...timeout, metadata: { ...timeout.metadata, install_id: "tablet" } });
  ctx.tables.users[0].id = "user-b";
  await recordAuthEvent._handler(ctx, timeout);
  ctx.tables.users[0].id = "user-a";
  setSystemTime(new Date("2026-12-13T00:15:01Z"));
  await recordAuthEvent._handler(ctx, timeout);
  expect(ctx.tables.notifications_outbox).toHaveLength(0);
});

test("unrelated diagnostics cannot hide a repeat timeout", async () => {
  const ctx = context();
  setSystemTime(new Date("2026-12-13T00:00:00Z"));
  await recordAuthEvent._handler(ctx, timeout);
  setSystemTime(new Date("2026-12-13T00:01:00Z"));
  for (let i = 0; i < 100; i++) await recordAuthEvent._handler(ctx, { ...timeout, severity: "debug" });
  setSystemTime(new Date("2026-12-13T00:02:00Z"));
  await recordAuthEvent._handler(ctx, timeout);
  expect(ctx.tables.notifications_outbox).toHaveLength(1);
});

test("foreground failures, missing sessions, errors and unexpected sign-outs alert immediately", async () => {
  const ctx = context();
  await recordAuthEvent._handler(ctx, { ...timeout, event_type: "foreground_session_failed" });
  await recordAuthEvent._handler(ctx, {
    ...timeout, error_message: "No session", metadata: { ...timeout.metadata, is_missing_session_error: true },
  });
  await recordAuthEvent._handler(ctx, { ...timeout, severity: "error" });
  await recordAuthEvent._handler(ctx, { ...timeout, event_type: "revoked_session_detected" });
  await recordAuthEvent._handler(ctx, { ...timeout, event_type: "forced_unauthenticated" });
  await recordAuthEvent._handler(ctx, {
    event_type: "signed_out_received", severity: "warning", metadata: { is_expected_sign_out: false },
  });
  expect(ctx.tables.notifications_outbox).toHaveLength(6);
});

test("a signed-out client cannot trigger an alert by reporting another account's sign-out", async () => {
  const ctx = context();
  ctx.auth.getUserIdentity = async () => null;
  await recordAuthEvent._handler(ctx, {
    event_type: "signed_out_received", severity: "warning", user_id: "user-a",
    metadata: { install_id: "phone", is_expected_sign_out: false },
  });
  expect(ctx.tables.auth_diagnostic_events).toHaveLength(1);
  expect(ctx.tables.notifications_outbox).toHaveLength(0);
});

test("seven session timeouts retain all diagnostics but send one developer alert", async () => {
  setSystemTime(new Date("2026-11-09T13:06:35Z"));
  const ctx = context();
  for (let i = 0; i < 7; i++) await recordAuthEvent._handler(ctx, warning);
  expect(ctx.tables.auth_diagnostic_events).toHaveLength(7);
  expect(ctx.tables.notifications_outbox).toHaveLength(1);
  expect(ctx.tables.notifications_outbox[0].data_payload.diagnostic_event_id)
    .toBe(ctx.tables.auth_diagnostic_events[0].id);
});

test("cooldown crosses quarter-hour boundaries and alerts again after 15 minutes", async () => {
  const ctx = context();
  setSystemTime(new Date("2026-11-09T13:14:59Z"));
  await recordAuthEvent._handler(ctx, warning);
  ctx.tables.notifications_outbox[0].status = "sent";
  setSystemTime(new Date("2026-11-09T13:15:01Z"));
  await recordAuthEvent._handler(ctx, warning);
  setSystemTime(new Date("2026-11-09T13:29:58Z"));
  await recordAuthEvent._handler(ctx, warning);
  expect(ctx.tables.notifications_outbox).toHaveLength(1);
  setSystemTime(new Date("2026-11-09T13:29:59Z"));
  await recordAuthEvent._handler(ctx, warning);
  expect(ctx.tables.notifications_outbox).toHaveLength(2);
});

test("escalations, different failures and other users still alert during cooldown", async () => {
  const ctx = context();
  await recordAuthEvent._handler(ctx, warning);
  await recordAuthEvent._handler(ctx, { ...warning, severity: "error" });
  await recordAuthEvent._handler(ctx, { ...warning, error_kind: "ClerkAPIError" });
  await recordAuthEvent._handler(ctx, {
    ...warning, event_type: "foreground_session_failed", error_message: "Not signed in",
  });
  ctx.tables.users[0].id = "user-b";
  await recordAuthEvent._handler(ctx, warning);
  expect(ctx.tables.notifications_outbox).toHaveLength(5);
});

// The 2026-12-16 page: Cloudflare answered 520 and the app reported it from getSession and
// from the foreground handler.
const dropped = {
  severity: "warning",
  error_kind: "Failure",
  error_message: "Unexpected response from the server (520)",
  metadata: { install_id: "phone", app_lifecycle_state: "active" },
};

test("one failed foreground fetch pages once, whichever report arrives first", async () => {
  for (const order of [
    ["session_fetch_failed", "foreground_session_failed"],
    ["foreground_session_failed", "session_fetch_failed"],
  ]) {
    const ctx = context();
    setSystemTime(new Date("2026-12-16T14:30:03Z"));
    for (const event_type of order) await recordAuthEvent._handler(ctx, { ...dropped, event_type });
    expect(ctx.tables.auth_diagnostic_events).toHaveLength(2);
    expect(ctx.tables.notifications_outbox.map((row) => row.title)).toEqual([`Tidex auth diagnostic: ${order[0]}`]);
  }
});

test("a foreground failure still pages after another install, another failure, an escalation or a later attempt", async () => {
  const foreground = { ...dropped, event_type: "foreground_session_failed" };
  for (const [at, report] of [
    ["2026-12-16T14:30:00Z", { ...foreground, metadata: { ...dropped.metadata, install_id: "tablet" } }],
    ["2026-12-16T14:30:00Z", { ...foreground, error_message: "Unexpected response from the server (502)" }],
    ["2026-12-16T14:30:00Z", { ...foreground, severity: "error" }],
    ["2026-12-16T14:30:21Z", foreground],
  ]) {
    const ctx = context();
    setSystemTime(new Date("2026-12-16T14:30:00Z"));
    await recordAuthEvent._handler(ctx, { ...dropped, event_type: "session_fetch_failed" });
    setSystemTime(new Date(at));
    await recordAuthEvent._handler(ctx, report);
    expect(ctx.tables.notifications_outbox).toHaveLength(2);
  }
});

test("a quiet background failure cannot hide the foreground report", async () => {
  const ctx = context();
  await recordAuthEvent._handler(ctx, timeout);
  await recordAuthEvent._handler(ctx, { ...timeout, event_type: "foreground_session_failed" });
  expect(ctx.tables.notifications_outbox.map((row) => row.data_payload.event_type))
    .toEqual(["foreground_session_failed"]);
});

test("debug and expected sign-out events remain quiet", async () => {
  const ctx = context();
  await recordAuthEvent._handler(ctx, { ...warning, severity: "debug" });
  await recordAuthEvent._handler(ctx, { ...warning, event_type: "signed_out_received" });
  await recordAuthEvent._handler(ctx, {
    event_type: "signed_out_received", severity: "warning", metadata: { is_expected_sign_out: true },
  });
  expect(ctx.tables.auth_diagnostic_events).toHaveLength(3);
  expect(ctx.tables.notifications_outbox).toHaveLength(0);
});
