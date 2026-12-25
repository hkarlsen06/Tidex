import Foundation
import Observation
import Synchronization
import os.log

// MARK: - Partial update payloads

/// Collects the columns of a partial UPDATE payload for the fields marked dirty.
struct PartialUpdatePayload<Field: Hashable> {
  let dirtyFields: Set<Field>
  private(set) var data: [String: AnyJSON] = [:]

  /// Sets `column` when `field` is dirty. The value is only computed for dirty fields.
  mutating func set(
    _ field: Field, _ column: String, _ value: @autoclosure () throws -> AnyJSON
  ) rethrows {
    guard dirtyFields.contains(field) else { return }
    data[column] = try value()
  }
}

extension Optional {
  /// JSON value for a nullable column, `null` when the value is nil.
  func jsonOrNull(_ transform: (Wrapped) throws -> AnyJSON) rethrows -> AnyJSON {
    try map(transform) ?? .null
  }
}

// MARK: - Sync Errors

/// Errors that can occur during sync operations
enum SyncError: LocalizedError {
  case dateParsingFailed(table: SyncTable, id: String, rawValue: String)
  case localSaveFailed(table: SyncTable, message: String)
  case missingConflictSnapshot(table: SyncTable, id: String)
  case notFound(table: SyncTable, id: String)
  case notInConflict(table: SyncTable, id: String)
  case pullTimedOut
  case rowsNotPushed(count: Int)

  /// Technical description for logging
  var errorDescription: String? {
    switch self {
    case .notFound(let table, let id):
      return "\(table.displayName) with id \(id) not found"

    case .notInConflict(let table, let id):
      return "\(table.displayName) with id \(id) is not in conflict state"

    case .missingConflictSnapshot(let table, let id):
      return "\(table.displayName) with id \(id) has no conflict snapshot"

    case .dateParsingFailed(let table, let id, let rawValue):
      return "\(table.displayName) with id \(id) has unparseable date field: '\(rawValue)'"

    case .localSaveFailed(let table, let message):  // swiftlint:disable:this pattern_matching_keywords
      return "Failed to save pulled \(table.displayName) rows locally: \(message)"

    case .pullTimedOut:
      return "Pulling server changes timed out"

    case .rowsNotPushed(let count):
      return "\(count) local changes could not be pushed and stay queued for the next sync"
    }
  }

  /// User-friendly message for UI display
  var userFriendlyMessage: String {
    switch self {
    case .notFound:
      return "Sync failed: Record not found locally. Please refresh and try again."

    case .notInConflict, .missingConflictSnapshot:
      return "Sync failed: Conflict state mismatch. Please refresh and try again."

    case .dateParsingFailed(let table, let id, _):
      return
        "Sync failed: Server returned invalid data for \(table.displayName) (ID: \(id.prefix(8))...). Please contact support."

    case .localSaveFailed:
      return "Sync failed: Local changes could not be saved. Please try again."

    case .pullTimedOut:
      return "Sync failed: Server changes took too long to load. Please try again."

    case .rowsNotPushed:
      return "Sync failed: Some changes could not be sent. They will be retried."
    }
  }
}
