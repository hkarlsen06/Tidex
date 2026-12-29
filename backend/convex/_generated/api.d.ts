/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as account from "../account.js";
import type * as admin from "../admin.js";
import type * as adminStats from "../adminStats.js";
import type * as agreementUpkeep from "../agreementUpkeep.js";
import type * as appActivity from "../appActivity.js";
import type * as attachments from "../attachments.js";
import type * as calendarFeed from "../calendarFeed.js";
import type * as calendarSubscriptions from "../calendarSubscriptions.js";
import type * as crons from "../crons.js";
import type * as devices from "../devices.js";
import type * as diagnostics from "../diagnostics.js";
import type * as events from "../events.js";
import type * as feedback from "../feedback.js";
import type * as http from "../http.js";
import type * as images from "../images.js";
import type * as impersonation from "../impersonation.js";
import type * as jobs from "../jobs.js";
import type * as lib_adminStats from "../lib/adminStats.js";
import type * as lib_agreementUpkeep from "../lib/agreementUpkeep.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_blocks from "../lib/blocks.js";
import type * as lib_calendarFeed_date from "../lib/calendarFeed/date.js";
import type * as lib_calendarFeed_ics from "../lib/calendarFeed/ics.js";
import type * as lib_calendarFeed_locale from "../lib/calendarFeed/locale.js";
import type * as lib_calendarFeed_project from "../lib/calendarFeed/project.js";
import type * as lib_calendarFeed_types from "../lib/calendarFeed/types.js";
import type * as lib_clerk from "../lib/clerk.js";
import type * as lib_clerkWebhook from "../lib/clerkWebhook.js";
import type * as lib_columns from "../lib/columns.js";
import type * as lib_deviceNames from "../lib/deviceNames.js";
import type * as lib_liveActivityDelivery from "../lib/liveActivityDelivery.js";
import type * as lib_mcp_args from "../lib/mcp/args.js";
import type * as lib_mcp_db from "../lib/mcp/db.js";
import type * as lib_mcp_earnings from "../lib/mcp/earnings.js";
import type * as lib_mcp_pay from "../lib/mcp/pay.js";
import type * as lib_mcp_payPeriod from "../lib/mcp/payPeriod.js";
import type * as lib_mcp_plans from "../lib/mcp/plans.js";
import type * as lib_mcp_protocol from "../lib/mcp/protocol.js";
import type * as lib_mcp_recurring from "../lib/mcp/recurring.js";
import type * as lib_mcp_registry from "../lib/mcp/registry.js";
import type * as lib_mcp_shiftTimes from "../lib/mcp/shiftTimes.js";
import type * as lib_mcp_shifts from "../lib/mcp/shifts.js";
import type * as lib_mcp_social from "../lib/mcp/social.js";
import type * as lib_mcp_token from "../lib/mcp/token.js";
import type * as lib_messaging from "../lib/messaging.js";
import type * as lib_notificationPresentation from "../lib/notificationPresentation.js";
import type * as lib_notify from "../lib/notify.js";
import type * as lib_olderBuilds from "../lib/olderBuilds.js";
import type * as lib_ownRows from "../lib/ownRows.js";
import type * as lib_payrollCompatibility from "../lib/payrollCompatibility.js";
import type * as lib_pushDevices from "../lib/pushDevices.js";
import type * as lib_revision from "../lib/revision.js";
import type * as lib_savedRules from "../lib/savedRules.js";
import type * as lib_scheduleTimeZone from "../lib/scheduleTimeZone.js";
import type * as lib_shared_dateUtils from "../lib/shared/dateUtils.js";
import type * as lib_shared_liveActivityPay from "../lib/shared/liveActivityPay.js";
import type * as lib_shared_liveActivityPayload from "../lib/shared/liveActivityPayload.js";
import type * as lib_shared_liveActivityScheduling from "../lib/shared/liveActivityScheduling.js";
import type * as lib_shared_objectionable from "../lib/shared/objectionable.js";
import type * as lib_shared_payroll_adjustments from "../lib/shared/payroll/adjustments.js";
import type * as lib_shared_payroll_breakdown from "../lib/shared/payroll/breakdown.js";
import type * as lib_shared_payroll_breaks from "../lib/shared/payroll/breaks.js";
import type * as lib_shared_payroll_calc from "../lib/shared/payroll/calc.js";
import type * as lib_shared_payroll_conflicts from "../lib/shared/payroll/conflicts.js";
import type * as lib_shared_payroll_currencyAggregate from "../lib/shared/payroll/currencyAggregate.js";
import type * as lib_shared_payroll_dates from "../lib/shared/payroll/dates.js";
import type * as lib_shared_payroll_engine from "../lib/shared/payroll/engine.js";
import type * as lib_shared_payroll_index from "../lib/shared/payroll/index.js";
import type * as lib_shared_payroll_limits from "../lib/shared/payroll/limits.js";
import type * as lib_shared_payroll_midnightEnds from "../lib/shared/payroll/midnightEnds.js";
import type * as lib_shared_payroll_norwegianHolidays from "../lib/shared/payroll/norwegianHolidays.js";
import type * as lib_shared_payroll_overtimeRates from "../lib/shared/payroll/overtimeRates.js";
import type * as lib_shared_payroll_pauseWindows from "../lib/shared/payroll/pauseWindows.js";
import type * as lib_shared_payroll_payChange from "../lib/shared/payroll/payChange.js";
import type * as lib_shared_payroll_payPeriod from "../lib/shared/payroll/payPeriod.js";
import type * as lib_shared_payroll_payout from "../lib/shared/payroll/payout.js";
import type * as lib_shared_payroll_periods from "../lib/shared/payroll/periods.js";
import type * as lib_shared_payroll_presets from "../lib/shared/payroll/presets.js";
import type * as lib_shared_payroll_revision from "../lib/shared/payroll/revision.js";
import type * as lib_shared_payroll_rows from "../lib/shared/payroll/rows.js";
import type * as lib_shared_payroll_samplePay from "../lib/shared/payroll/samplePay.js";
import type * as lib_shared_payroll_snapshots from "../lib/shared/payroll/snapshots.js";
import type * as lib_shared_payroll_stats from "../lib/shared/payroll/stats.js";
import type * as lib_shared_payroll_supplementStacking from "../lib/shared/payroll/supplementStacking.js";
import type * as lib_shared_payroll_tax from "../lib/shared/payroll/tax.js";
import type * as lib_shared_payroll_totals from "../lib/shared/payroll/totals.js";
import type * as lib_shared_payroll_types from "../lib/shared/payroll/types.js";
import type * as lib_shared_payroll_wageAddition from "../lib/shared/payroll/wageAddition.js";
import type * as lib_shared_recurring_types from "../lib/shared/recurring/types.js";
import type * as lib_shared_recurring_utils from "../lib/shared/recurring/utils.js";
import type * as lib_shared_timeUtils from "../lib/shared/timeUtils.js";
import type * as lib_syncWrite from "../lib/syncWrite.js";
import type * as lib_tariffCatalogue from "../lib/tariffCatalogue.js";
import type * as lib_tariffCatalogue_cleaning from "../lib/tariffCatalogue/cleaning.js";
import type * as lib_tariffCatalogue_existing from "../lib/tariffCatalogue/existing.js";
import type * as lib_tariffCatalogue_history from "../lib/tariffCatalogue/history.js";
import type * as lib_tariffCatalogue_kiosk from "../lib/tariffCatalogue/kiosk.js";
import type * as lib_tariffCatalogue_model from "../lib/tariffCatalogue/model.js";
import type * as lib_tariffCatalogue_presentation from "../lib/tariffCatalogue/presentation.js";
import type * as lib_tariffCatalogue_publicSector from "../lib/tariffCatalogue/publicSector.js";
import type * as lib_tariffCatalogue_retail from "../lib/tariffCatalogue/retail.js";
import type * as lib_tariffCatalogue_retailHolidays from "../lib/tariffCatalogue/retailHolidays.js";
import type * as lib_tariffCatalogue_statutory from "../lib/tariffCatalogue/statutory.js";
import type * as lib_uploadIntents from "../lib/uploadIntents.js";
import type * as lib_validators from "../lib/validators.js";
import type * as lib_webPush from "../lib/webPush.js";
import type * as lib_webReminders from "../lib/webReminders.js";
import type * as lib_webRoutes from "../lib/webRoutes.js";
import type * as liveActivities from "../liveActivities.js";
import type * as maintenance from "../maintenance.js";
import type * as mcp from "../mcp.js";
import type * as mcpPay from "../mcpPay.js";
import type * as mcpPlans from "../mcpPlans.js";
import type * as mcpShifts from "../mcpShifts.js";
import type * as mcpSocial from "../mcpSocial.js";
import type * as messages from "../messages.js";
import type * as monitoring from "../monitoring.js";
import type * as notificationPreferences from "../notificationPreferences.js";
import type * as onboarding from "../onboarding.js";
import type * as payrollAdjustments from "../payrollAdjustments.js";
import type * as push from "../push.js";
import type * as recurringShifts from "../recurringShifts.js";
import type * as scheduleTimeZone from "../scheduleTimeZone.js";
import type * as sharing from "../sharing.js";
import type * as sync from "../sync.js";
import type * as tariffMaintenance from "../tariffMaintenance.js";
import type * as tariffs from "../tariffs.js";
import type * as threads from "../threads.js";
import type * as userSettings from "../userSettings.js";
import type * as userShifts from "../userShifts.js";
import type * as users from "../users.js";
import type * as wageSnapshots from "../wageSnapshots.js";
import type * as webPush from "../webPush.js";
import type * as webReminders from "../webReminders.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  account: typeof account;
  admin: typeof admin;
  adminStats: typeof adminStats;
  agreementUpkeep: typeof agreementUpkeep;
  appActivity: typeof appActivity;
  attachments: typeof attachments;
  calendarFeed: typeof calendarFeed;
  calendarSubscriptions: typeof calendarSubscriptions;
  crons: typeof crons;
  devices: typeof devices;
  diagnostics: typeof diagnostics;
  events: typeof events;
  feedback: typeof feedback;
  http: typeof http;
  images: typeof images;
  impersonation: typeof impersonation;
  jobs: typeof jobs;
  "lib/adminStats": typeof lib_adminStats;
  "lib/agreementUpkeep": typeof lib_agreementUpkeep;
  "lib/auth": typeof lib_auth;
  "lib/blocks": typeof lib_blocks;
  "lib/calendarFeed/date": typeof lib_calendarFeed_date;
  "lib/calendarFeed/ics": typeof lib_calendarFeed_ics;
  "lib/calendarFeed/locale": typeof lib_calendarFeed_locale;
  "lib/calendarFeed/project": typeof lib_calendarFeed_project;
  "lib/calendarFeed/types": typeof lib_calendarFeed_types;
  "lib/clerk": typeof lib_clerk;
  "lib/clerkWebhook": typeof lib_clerkWebhook;
  "lib/columns": typeof lib_columns;
  "lib/deviceNames": typeof lib_deviceNames;
  "lib/liveActivityDelivery": typeof lib_liveActivityDelivery;
  "lib/mcp/args": typeof lib_mcp_args;
  "lib/mcp/db": typeof lib_mcp_db;
  "lib/mcp/earnings": typeof lib_mcp_earnings;
  "lib/mcp/pay": typeof lib_mcp_pay;
  "lib/mcp/payPeriod": typeof lib_mcp_payPeriod;
  "lib/mcp/plans": typeof lib_mcp_plans;
  "lib/mcp/protocol": typeof lib_mcp_protocol;
  "lib/mcp/recurring": typeof lib_mcp_recurring;
  "lib/mcp/registry": typeof lib_mcp_registry;
  "lib/mcp/shiftTimes": typeof lib_mcp_shiftTimes;
  "lib/mcp/shifts": typeof lib_mcp_shifts;
  "lib/mcp/social": typeof lib_mcp_social;
  "lib/mcp/token": typeof lib_mcp_token;
  "lib/messaging": typeof lib_messaging;
  "lib/notificationPresentation": typeof lib_notificationPresentation;
  "lib/notify": typeof lib_notify;
  "lib/olderBuilds": typeof lib_olderBuilds;
  "lib/ownRows": typeof lib_ownRows;
  "lib/payrollCompatibility": typeof lib_payrollCompatibility;
  "lib/pushDevices": typeof lib_pushDevices;
  "lib/revision": typeof lib_revision;
  "lib/savedRules": typeof lib_savedRules;
  "lib/scheduleTimeZone": typeof lib_scheduleTimeZone;
  "lib/shared/dateUtils": typeof lib_shared_dateUtils;
  "lib/shared/liveActivityPay": typeof lib_shared_liveActivityPay;
  "lib/shared/liveActivityPayload": typeof lib_shared_liveActivityPayload;
  "lib/shared/liveActivityScheduling": typeof lib_shared_liveActivityScheduling;
  "lib/shared/objectionable": typeof lib_shared_objectionable;
  "lib/shared/payroll/adjustments": typeof lib_shared_payroll_adjustments;
  "lib/shared/payroll/breakdown": typeof lib_shared_payroll_breakdown;
  "lib/shared/payroll/breaks": typeof lib_shared_payroll_breaks;
  "lib/shared/payroll/calc": typeof lib_shared_payroll_calc;
  "lib/shared/payroll/conflicts": typeof lib_shared_payroll_conflicts;
  "lib/shared/payroll/currencyAggregate": typeof lib_shared_payroll_currencyAggregate;
  "lib/shared/payroll/dates": typeof lib_shared_payroll_dates;
  "lib/shared/payroll/engine": typeof lib_shared_payroll_engine;
  "lib/shared/payroll/index": typeof lib_shared_payroll_index;
  "lib/shared/payroll/limits": typeof lib_shared_payroll_limits;
  "lib/shared/payroll/midnightEnds": typeof lib_shared_payroll_midnightEnds;
  "lib/shared/payroll/norwegianHolidays": typeof lib_shared_payroll_norwegianHolidays;
  "lib/shared/payroll/overtimeRates": typeof lib_shared_payroll_overtimeRates;
  "lib/shared/payroll/pauseWindows": typeof lib_shared_payroll_pauseWindows;
  "lib/shared/payroll/payChange": typeof lib_shared_payroll_payChange;
  "lib/shared/payroll/payPeriod": typeof lib_shared_payroll_payPeriod;
  "lib/shared/payroll/payout": typeof lib_shared_payroll_payout;
  "lib/shared/payroll/periods": typeof lib_shared_payroll_periods;
  "lib/shared/payroll/presets": typeof lib_shared_payroll_presets;
  "lib/shared/payroll/revision": typeof lib_shared_payroll_revision;
  "lib/shared/payroll/rows": typeof lib_shared_payroll_rows;
  "lib/shared/payroll/samplePay": typeof lib_shared_payroll_samplePay;
  "lib/shared/payroll/snapshots": typeof lib_shared_payroll_snapshots;
  "lib/shared/payroll/stats": typeof lib_shared_payroll_stats;
  "lib/shared/payroll/supplementStacking": typeof lib_shared_payroll_supplementStacking;
  "lib/shared/payroll/tax": typeof lib_shared_payroll_tax;
  "lib/shared/payroll/totals": typeof lib_shared_payroll_totals;
  "lib/shared/payroll/types": typeof lib_shared_payroll_types;
  "lib/shared/payroll/wageAddition": typeof lib_shared_payroll_wageAddition;
  "lib/shared/recurring/types": typeof lib_shared_recurring_types;
  "lib/shared/recurring/utils": typeof lib_shared_recurring_utils;
  "lib/shared/timeUtils": typeof lib_shared_timeUtils;
  "lib/syncWrite": typeof lib_syncWrite;
  "lib/tariffCatalogue": typeof lib_tariffCatalogue;
  "lib/tariffCatalogue/cleaning": typeof lib_tariffCatalogue_cleaning;
  "lib/tariffCatalogue/existing": typeof lib_tariffCatalogue_existing;
  "lib/tariffCatalogue/history": typeof lib_tariffCatalogue_history;
  "lib/tariffCatalogue/kiosk": typeof lib_tariffCatalogue_kiosk;
  "lib/tariffCatalogue/model": typeof lib_tariffCatalogue_model;
  "lib/tariffCatalogue/presentation": typeof lib_tariffCatalogue_presentation;
  "lib/tariffCatalogue/publicSector": typeof lib_tariffCatalogue_publicSector;
  "lib/tariffCatalogue/retail": typeof lib_tariffCatalogue_retail;
  "lib/tariffCatalogue/retailHolidays": typeof lib_tariffCatalogue_retailHolidays;
  "lib/tariffCatalogue/statutory": typeof lib_tariffCatalogue_statutory;
  "lib/uploadIntents": typeof lib_uploadIntents;
  "lib/validators": typeof lib_validators;
  "lib/webPush": typeof lib_webPush;
  "lib/webReminders": typeof lib_webReminders;
  "lib/webRoutes": typeof lib_webRoutes;
  liveActivities: typeof liveActivities;
  maintenance: typeof maintenance;
  mcp: typeof mcp;
  mcpPay: typeof mcpPay;
  mcpPlans: typeof mcpPlans;
  mcpShifts: typeof mcpShifts;
  mcpSocial: typeof mcpSocial;
  messages: typeof messages;
  monitoring: typeof monitoring;
  notificationPreferences: typeof notificationPreferences;
  onboarding: typeof onboarding;
  payrollAdjustments: typeof payrollAdjustments;
  push: typeof push;
  recurringShifts: typeof recurringShifts;
  scheduleTimeZone: typeof scheduleTimeZone;
  sharing: typeof sharing;
  sync: typeof sync;
  tariffMaintenance: typeof tariffMaintenance;
  tariffs: typeof tariffs;
  threads: typeof threads;
  userSettings: typeof userSettings;
  userShifts: typeof userShifts;
  users: typeof users;
  wageSnapshots: typeof wageSnapshots;
  webPush: typeof webPush;
  webReminders: typeof webReminders;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
