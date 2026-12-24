import Foundation
import SwiftData

// MARK: - Local Notification Preferences

/// SwiftData model for locally persisted notification preferences
/// Maps to the `notification_preferences` table
/// The row has no revision or per-field dirty tracking: a push sends every synced field, and a
/// pull replaces them unless the row is dirty. `smartNotificationsEnabled` stays on the device.
@Model
final class LocalNotificationPreferences {
  // MARK: - Primary Key

  /// User ID (primary key - one preferences row per user)
  @Attribute(.unique)
  var userId: String

  // MARK: - Notification Preferences Data

  /// Whether shift reminders are enabled
  var shiftRemindersEnabled: Bool

  /// Array of reminder times in minutes before shift (e.g., [60, 300] = 1hr and 5hr before)
  var shiftReminderMinutesArray: [Int]

  /// Whether notifications for shared shift changes are enabled
  var sharedShiftsEnabled: Bool

  /// Whether smart notifications are enabled
  var smartNotificationsEnabled: Bool?

  // MARK: - Server Metadata

  /// Server's updated_at timestamp
  var serverUpdatedAt: Date

  // MARK: - Sync Metadata

  /// Current sync status (clean or dirty, no conflict detection)
  var syncStatusRaw: String

  /// When the user last modified this record locally
  var localUpdatedAt: Date

  // MARK: - Computed Properties

  var syncStatus: SyncStatus {
    get { SyncStatus(rawValue: syncStatusRaw) ?? .clean }
    set { syncStatusRaw = newValue.rawValue }
  }

  /// Whether this record has local changes that need to be pushed
  var isDirty: Bool {
    syncStatus == .dirty
  }

  // MARK: - Initialization

  init(
    userId: String,
    shiftRemindersEnabled: Bool = true,
    shiftReminderMinutesArray: [Int] = [300],
    sharedShiftsEnabled: Bool = true,
    smartNotificationsEnabled: Bool = true,
    serverUpdatedAt: Date = Date(),
    syncStatus: SyncStatus = .clean,
    localUpdatedAt: Date = Date()
  ) {
    self.userId = userId
    self.shiftRemindersEnabled = shiftRemindersEnabled
    self.shiftReminderMinutesArray = shiftReminderMinutesArray
    self.sharedShiftsEnabled = sharedShiftsEnabled
    self.smartNotificationsEnabled = smartNotificationsEnabled
    self.serverUpdatedAt = serverUpdatedAt
    self.syncStatusRaw = syncStatus.rawValue
    self.localUpdatedAt = localUpdatedAt
  }

  // MARK: - Default Values

  /// Default reminder minutes (5 hours before shift)
  static let defaultReminderMinutes: [Int] = [300]

  /// The preferences a user has before choosing any. They are not an edit, so they stay clean:
  /// the server uses the same defaults without a row, and on a new device a screen can ask for
  /// the preferences before the first pull. Pushed, the defaults would replace the ones the
  /// user saved on the server.
  static func defaults(for userId: String) -> LocalNotificationPreferences {
    LocalNotificationPreferences(
      userId: userId.uppercased(),
      shiftRemindersEnabled: true,
      shiftReminderMinutesArray: defaultReminderMinutes,
      sharedShiftsEnabled: true,
      smartNotificationsEnabled: true,
      serverUpdatedAt: Date(),
      syncStatus: .clean,
      localUpdatedAt: Date()
    )
  }
}

// MARK: - Server Response Model

/// Codable model matching the notification_preferences table structure
struct NotificationPreferencesRow: Codable {
  let user_id: String
  let shared_shifts_enabled: Bool
  let shift_reminders_enabled: Bool
  let shift_reminder_minutes_array: [Int]?
  let updated_at: String

  /// Parse updated_at string to Date
  var updatedAtDate: Date? {
    FormatterCache.iso8601Formatter().date(from: updated_at)
  }
}

// MARK: - Conversion Extensions

extension LocalNotificationPreferences {
  /// Create from a server response row
  static func from(
    serverRow: NotificationPreferencesRow,
    serverUpdatedAt: Date
  ) -> LocalNotificationPreferences {
    LocalNotificationPreferences(
      userId: serverRow.user_id,
      shiftRemindersEnabled: serverRow.shift_reminders_enabled,
      shiftReminderMinutesArray: serverRow.shift_reminder_minutes_array ?? defaultReminderMinutes,
      sharedShiftsEnabled: serverRow.shared_shifts_enabled,
      smartNotificationsEnabled: true,
      serverUpdatedAt: serverUpdatedAt,
      syncStatus: .clean,
      localUpdatedAt: Date()
    )
  }

  /// Update from server row (preserves local changes if dirty)
  func updateFromServer(row: NotificationPreferencesRow, serverUpdatedAt: Date) {
    // An edit that has not been pushed wins over the server row.
    guard syncStatus == .clean else { return }

    self.shiftRemindersEnabled = row.shift_reminders_enabled
    self.shiftReminderMinutesArray =
      row.shift_reminder_minutes_array ?? LocalNotificationPreferences.defaultReminderMinutes
    self.sharedShiftsEnabled = row.shared_shifts_enabled
    self.serverUpdatedAt = serverUpdatedAt
  }

  /// What an edit on this phone changed.
  enum LocalEdit {
    case nothing
    /// Only smart notifications, which are a setting of this phone and never reach the server.
    case deviceOnly
    /// A setting the server holds, so the row is now unsent.
    case synced
  }

  /// Applies an edit made on this phone. A nil argument leaves that setting as it is.
  ///
  /// A change of only smart notifications keeps the row clean. Marked as unsent, the row would
  /// stop taking pulled changes, and its push would send this phone's copy of the other settings
  /// over a change made elsewhere.
  func applyLocalEdit(
    remindersEnabled: Bool? = nil,
    reminderMinutes: [Int]? = nil,
    sharedShiftsEnabled: Bool? = nil,
    smartNotificationsEnabled: Bool? = nil
  ) -> LocalEdit {
    var edit = LocalEdit.nothing
    if let smartNotificationsEnabled,
      smartNotificationsEnabled != (self.smartNotificationsEnabled ?? true)
    {
      self.smartNotificationsEnabled = smartNotificationsEnabled
      edit = .deviceOnly
    }
    if let remindersEnabled, remindersEnabled != shiftRemindersEnabled {
      shiftRemindersEnabled = remindersEnabled
      edit = .synced
    }
    if let reminderMinutes, reminderMinutes != shiftReminderMinutesArray {
      shiftReminderMinutesArray = reminderMinutes
      edit = .synced
    }
    if let sharedShiftsEnabled, sharedShiftsEnabled != self.sharedShiftsEnabled {
      self.sharedShiftsEnabled = sharedShiftsEnabled
      edit = .synced
    }
    if edit == .synced {
      markDirty()
    }
    return edit
  }

  /// Mark as dirty after local modification
  func markDirty() {
    syncStatus = .dirty
    localUpdatedAt = Date()
  }

  /// Mark as clean after successful push
  func markClean(serverUpdatedAt: Date) {
    syncStatus = .clean
    self.serverUpdatedAt = serverUpdatedAt
  }

  /// Mark as clean after a push, unless the user edited the preferences while it was in flight.
  /// Every edit sets `localUpdatedAt`, so a value other than `pushedLocalUpdatedAt` means the
  /// pushed values are stale. The row then stays dirty and the next sync pushes the edit.
  func markPushed(serverUpdatedAt: Date, pushedLocalUpdatedAt: Date) {
    self.serverUpdatedAt = serverUpdatedAt
    if localUpdatedAt == pushedLocalUpdatedAt {
      syncStatus = .clean
    }
  }
}
