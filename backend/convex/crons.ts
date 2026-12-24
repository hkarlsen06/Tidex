import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Queueing a push schedules the sender for its due time. This catches anything a
// schedule missed, like process-pending-push-notifications did once a minute.
crons.interval("push notifications", { minutes: 1 }, internal.push.run, {});

// Shift and event reminders for browsers. iOS schedules its own as local notifications.
crons.interval("web reminders", { minutes: 5 }, internal.webReminders.tick, {});

// process-live-activities: starts and ends Live Activities for shifts in progress.
crons.cron("live activities", "1,16,31,46 * * * *", internal.liveActivities.run, {});

// The pg_cron purges, at the same UTC times. The diagnostics purge runs daily instead of
// weekly, so sign-in reports go within a day of the 90 the privacy policy names.
crons.cron("purge soft deletes", "30 3 * * *", internal.maintenance.purgeSoftDeletes, {});
crons.cron("clean up outbox", "0 4 * * 0", internal.maintenance.cleanupOutbox, {});
crons.cron("purge auth diagnostics", "45 4 * * *", internal.maintenance.purgeDiagnostics, {});
crons.cron("clear emails of deleted accounts", "55 4 * * *", internal.maintenance.clearDeletedEmails, {});
crons.cron("purge app activity hours", "50 4 * * *", internal.maintenance.purgeActivityHours, {});
crons.cron("purge stale typing and uploads", "10 * * * *", internal.maintenance.purgeStaleMessagingRows, {});
crons.cron("purge orphaned upload files", "20 5 * * *", internal.maintenance.purgeOrphanFiles, {});
crons.cron("purge web reminder records", "40 5 * * *", internal.maintenance.purgeWebReminders, {});
crons.cron("purge ended Clerk sessions", "45 5 * * *", internal.maintenance.purgeEndedSessions, {});
crons.cron("purge Live Activity deliveries", "50 5 * * *", internal.maintenance.purgeLiveActivityDeliveries, {});

// Brings the agreement rules saved pay entries copied up to date with the catalogue.
crons.cron("keep agreement pay current", "15 3 * * *", internal.agreementUpkeep.run, {});

// Account deletions that stopped partway, for example on a Clerk outage.
crons.interval("resume account deletions", { minutes: 15 }, internal.account.resume, {});

export default crons;
