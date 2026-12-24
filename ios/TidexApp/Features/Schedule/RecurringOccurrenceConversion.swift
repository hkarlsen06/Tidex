import Foundation

/// Turns one occurrence of a repeating shift into a single shift.
internal enum RecurringOccurrenceConversion {
  /// Creates the single shift before the date leaves the repeating shift. Creating it can fail,
  /// for example when the job is archived or has no pay set up, and the occurrence and its note
  /// then stay as they were. If a later step fails, the date shows both shifts, which the user
  /// sees and can delete. A lost shift would go unnoticed.
  @MainActor
  internal static func run(
    createShift: () async throws -> Void,
    removeOccurrence: () async throws -> Void,
    clearNote: () async throws -> Void
  ) async throws {
    try await createShift()
    try await removeOccurrence()
    try await clearNote()
  }
}
