// swiftlint:disable explicit_acl explicit_type_interface
// swiftlint:disable:previous blanket_disable_command
import Foundation
import SwiftData

// MARK: - Local User Shift

/// SwiftData model for locally persisted user shifts
/// Maps to the `user_shifts` table
@Model
final class LocalUserShift {
  // MARK: - Primary Key & Foreign Key

  /// Unique identifier (UUID string from server)
  @Attribute(.unique)
  var id: String

  var userId: String

  // MARK: - Shift Data

  /// Job that owns this shift (nullable during rollout compatibility)
  var jobId: String?

  /// Date of the shift (stored as Date, derived from YYYY-MM-DD)
  var shiftDate: Date

  /// Start time in HH:mm format
  var startTime: String

  /// End time in HH:mm format (can be less than startTime for cross-midnight)
  var endTime: String

  /// Private note for this shift
  var note: String?

  /// Custom pause windows JSON blob (nullable)
  /// Stored as canonical JSON Data for reliable diffing
  var customPauseWindows: Data?

  /// Custom supplements JSON blob (nullable)
  /// Stored as canonical JSON Data for reliable diffing
  var customSupplements: Data?

  // MARK: - Server Metadata

  var serverUpdatedAt: Date

  /// Server's revision number for optimistic concurrency
  var serverRevision: Int64

  /// Server's deleted_at timestamp (soft delete)
  var serverDeletedAt: Date?

  // MARK: - Sync Metadata

  var syncStatusRaw: String

  /// Fields modified locally since last sync (JSON array of field keys)
  var dirtyFields: Data

  /// Snapshot of server data at last sync (for conflict detection)
  /// Contains JSON-encoded UserShiftServerSnapshot
  var lastSyncedSnapshot: Data

  var localUpdatedAt: Date

  /// Server version on conflict (for resolution UI)
  /// Contains JSON-encoded UserShiftServerSnapshot
  var conflictServerSnapshot: Data?

  // MARK: - Computed Properties

  var syncStatus: SyncStatus {
    get { SyncStatus(rawValue: syncStatusRaw) ?? .clean }
    set { syncStatusRaw = newValue.rawValue }
  }

  /// Decoded dirty fields
  /// When decoding fails (corrupted data), treats record as fully dirty to prevent silent data loss
  var dirtyFieldKeys: Set<UserShiftField> {
    get { decodeDirtyFields(dirtyFields, of: "shift \(id)") }
    set { dirtyFields = encodeDirtyFields(newValue) }
  }

  /// Decoded custom supplements
  var decodedCustomSupplements: CustomSupplementsData? {
    guard let data = customSupplements else { return nil }
    return try? kSyncJSONDecoder.decode(CustomSupplementsData.self, from: data)
  }

  /// Decoded custom pause windows
  var decodedCustomPauseWindows: CustomPauseWindows? {
    guard let data = customPauseWindows else { return nil }
    return PauseWindowSupport.normalize(
      try? kSyncJSONDecoder.decode(CustomPauseWindows.self, from: data))
  }

  /// Shift date as ISO string (YYYY-MM-DD)
  var shiftDateString: String {
    StoredDay.string(for: shiftDate)
  }

  var isDeleted: Bool {
    serverDeletedAt != nil
  }

  // MARK: - Initialization

  init(
    id: String,
    userId: String,
    jobId: String? = nil,
    shiftDate: Date,
    startTime: String,
    endTime: String,
    note: String? = nil,
    customPauseWindows: Data? = nil,
    customSupplements: Data? = nil,
    serverUpdatedAt: Date,
    serverRevision: Int64,
    serverDeletedAt: Date? = nil,
    syncStatus: SyncStatus = .clean,
    dirtyFields: Data = Data(),
    lastSyncedSnapshot: Data,
    localUpdatedAt: Date,
    conflictServerSnapshot: Data? = nil
  ) {
    self.id = id
    self.userId = userId
    self.jobId = jobId
    self.shiftDate = shiftDate
    self.startTime = startTime
    self.endTime = endTime
    self.note = ShiftNoteSupport.normalize(note)
    self.customPauseWindows = customPauseWindows
    self.customSupplements = customSupplements
    self.serverUpdatedAt = serverUpdatedAt
    self.serverRevision = serverRevision
    self.serverDeletedAt = serverDeletedAt
    self.syncStatusRaw = syncStatus.rawValue
    self.dirtyFields = dirtyFields
    self.lastSyncedSnapshot = lastSyncedSnapshot
    self.localUpdatedAt = localUpdatedAt
    self.conflictServerSnapshot = conflictServerSnapshot
  }

}

// MARK: - Server Snapshot

/// Snapshot of server data for a user shift
/// Used for conflict detection and field-level diffing
struct UserShiftServerSnapshot: Codable, Equatable {
  let jobId: String?
  let shiftDate: String
  let startTime: String
  let endTime: String
  let note: String?
  let customPauseWindows: Data?
  let customSupplements: Data?
  let updatedAt: Date
  let revision: Int64
  let deletedAt: Date?

  /// Create snapshot from a ShiftRow server response
  static func from(row: SyncShiftRow, updatedAt: Date, deletedAt: Date?) -> Self {
    from(
      jobId: row.job_id,
      shiftDate: row.shift_date,
      startTime: row.start_time,
      endTime: row.end_time,
      note: row.note,
      customPauseWindows: row.custom_pause_windows,
      customSupplements: row.custom_supplements,
      updatedAt: updatedAt,
      revision: row.revision,
      deletedAt: deletedAt
    )
  }

  static func from(  // swiftlint:disable:this function_parameter_count
    jobId: String?,
    shiftDate: String,
    startTime: String,
    endTime: String,
    note: String?,
    customPauseWindows: CustomPauseWindows?,
    customSupplements: CustomSupplementsData?,
    updatedAt: Date,
    revision: Int64,
    deletedAt: Date?
  ) -> Self {
    let pauseWindowsData = PauseWindowSupport.normalize(customPauseWindows).flatMap {
      try? kCanonicalJSONEncoder.encode($0)
    }
    let supplementsData = customSupplements.flatMap { try? kCanonicalJSONEncoder.encode($0) }
    return Self(
      jobId: jobId,
      shiftDate: shiftDate,
      startTime: startTime,
      endTime: endTime,
      note: ShiftNoteSupport.normalize(note),
      customPauseWindows: pauseWindowsData,
      customSupplements: supplementsData,
      updatedAt: updatedAt,
      revision: revision,
      deletedAt: deletedAt
    )
  }

  /// Compute changed fields compared to another snapshot
  func changedFields(from other: Self) -> Set<UserShiftField> {
    var changed: Set<UserShiftField> = []

    if jobId != other.jobId {
      changed.insert(.jobId)
    }
    if shiftDate != other.shiftDate {
      changed.insert(.shiftDate)
    }
    if startTime != other.startTime {
      changed.insert(.startTime)
    }
    if endTime != other.endTime {
      changed.insert(.endTime)
    }
    if note != other.note {
      changed.insert(.note)
    }
    if customPauseWindows != other.customPauseWindows {
      changed.insert(.customPauseWindows)
    }
    if customSupplements != other.customSupplements {
      changed.insert(.customSupplements)
    }

    return changed
  }
}

// MARK: - Conversion Extensions

extension LocalUserShift {
  /// Convert to ShiftRow for use with existing payroll calculators
  func toShiftRow() -> ShiftRow {
    ShiftRow(
      id: id,
      user_id: userId,
      job_id: jobId,
      shift_date: shiftDateString,
      start_time: startTime,
      end_time: endTime,
      note: note,
      custom_pause_windows: decodedCustomPauseWindows,
      custom_supplements: decodedCustomSupplements,
      created_at: nil,
      updated_at: serverUpdatedAt,
      recurring_id: nil,
      recurring_anchor_weekday: nil
    )
  }
}
