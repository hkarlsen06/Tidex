import Foundation
import os.log

extension LocalRecurringShift {
  internal var syncStatus: SyncStatus {
    get { SyncStatus(rawValue: syncStatusRaw) ?? .clean }
    set { syncStatusRaw = newValue.rawValue }
  }

  /// Decoded dirty fields
  /// When decoding fails (corrupted data), treats record as fully dirty to prevent silent data loss
  internal var dirtyFieldKeys: Set<RecurringShiftField> {
    get { decodeDirtyFields(dirtyFields, of: "recurring shift \(id)") }
    set { dirtyFields = encodeDirtyFields(newValue) }
  }

  /// Decodes a stored column. When it is corrupt, falls back to the last synced server row.
  private func recovered<Value: Decodable>(
    _ data: Data?,
    _ field: String,
    from snapshotData: (RecurringShiftServerSnapshot) -> Data?,
    usable: (Value) -> Value? = { $0 }
  ) -> Value? {
    guard let data else { return nil }
    func decode(_ data: Data) -> Value? {
      (try? kSyncJSONDecoder.decode(Value.self, from: data)).flatMap(usable)
    }
    if let value = decode(data) { return value }
    guard let snapshot = RecurringShiftServerSnapshot.decode(from: lastSyncedSnapshot),
      let fallback = snapshotData(snapshot).flatMap(decode)
    else { return nil }
    syncLogger.warning(
      "Recovered corrupt \(field, privacy: .public) for recurring shift \(self.id) from last synced snapshot"
    )
    return fallback
  }

  /// Decoded selected days
  internal var decodedSelectedDays: SelectedDays {
    recovered(
      selectedDays, "selectedDays", from: { $0.selectedDays }, usable: { $0.isEmpty ? nil : $0 })
      ?? [:]
  }

  /// Decoded end condition
  internal var decodedEndCondition: EndCondition? {
    recovered(endCondition, "endCondition", from: { $0.endCondition })
  }

  /// Decoded exclusions
  internal var decodedExclusions: [String] {
    get { recovered(exclusions, "exclusions", from: { $0.exclusions }) ?? [] }
    set {
      exclusions = newValue.isEmpty ? nil : (try? kCanonicalJSONEncoder.encode(newValue))
    }
  }

  /// Decoded date-specific supplements
  internal var decodedDateSpecificSupplements: [String: CustomSupplementsData] {
    get {
      recovered(
        dateSpecificSupplements, "dateSpecificSupplements", from: { $0.dateSpecificSupplements })
        ?? [:]
    }
    set {
      dateSpecificSupplements =
        newValue.isEmpty ? nil : (try? kCanonicalJSONEncoder.encode(newValue))
    }
  }

  /// Decoded date-specific pause windows
  internal var decodedDateSpecificPauseWindows: DateSpecificPauseWindows {
    get {
      recovered(
        dateSpecificPauseWindows, "dateSpecificPauseWindows", from: { $0.dateSpecificPauseWindows },
        usable: { PauseWindowSupport.normalize($0) }) ?? [:]
    }
    set {
      dateSpecificPauseWindows = PauseWindowSupport.normalize(newValue).flatMap { pauseWindows in
        try? kCanonicalJSONEncoder.encode(pauseWindows)
      }
    }
  }

  /// Decoded date-specific notes
  internal var decodedDateSpecificNotes: [String: String] {
    get {
      recovered(
        dateSpecificNotes, "dateSpecificNotes", from: { $0.dateSpecificNotes },
        usable: { ShiftNoteSupport.normalizeDateSpecificNotes($0) }) ?? [:]
    }
    set {
      dateSpecificNotes = ShiftNoteSupport.normalizeDateSpecificNotes(newValue).flatMap { notes in
        try? kCanonicalJSONEncoder.encode(notes)
      }
    }
  }
}
