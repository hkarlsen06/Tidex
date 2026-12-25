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

  /// Decoded selected days
  internal var decodedSelectedDays: SelectedDays {
    if let decoded = try? kSyncJSONDecoder.decode(SelectedDays.self, from: selectedDays),
      !decoded.isEmpty
    {
      return decoded
    }

    if let snapshot = RecurringShiftServerSnapshot.decode(from: lastSyncedSnapshot),
      let fallback = try? kSyncJSONDecoder.decode(SelectedDays.self, from: snapshot.selectedDays),
      !fallback.isEmpty
    {
      syncLogger.warning(
        "Recovered corrupt selectedDays for recurring shift \(self.id) from last synced snapshot"
      )
      return fallback
    }

    return [:]
  }

  /// Decoded end condition
  internal var decodedEndCondition: EndCondition? {
    guard let data: Data = endCondition else {
      return nil
    }
    if let decoded = try? kSyncJSONDecoder.decode(EndCondition.self, from: data) {
      return decoded
    }

    if let snapshot = RecurringShiftServerSnapshot.decode(from: lastSyncedSnapshot),
      let fallback = snapshot.endCondition.flatMap({ endCondition in
        try? kSyncJSONDecoder.decode(EndCondition.self, from: endCondition)
      })
    {
      syncLogger.warning(
        "Recovered corrupt endCondition for recurring shift \(self.id) from last synced snapshot"
      )
      return fallback
    }

    return nil
  }

  /// Decoded exclusions
  internal var decodedExclusions: [String] {
    get {
      guard let data: Data = exclusions else {
        return []
      }
      if let decoded = try? kSyncJSONDecoder.decode([String].self, from: data) {
        return decoded
      }

      if let snapshot = RecurringShiftServerSnapshot.decode(from: lastSyncedSnapshot),
        let fallback = snapshot.exclusions.flatMap({ exclusions in
          try? kSyncJSONDecoder.decode([String].self, from: exclusions)
        })
      {
        syncLogger.warning(
          "Recovered corrupt exclusions for recurring shift \(self.id) from last synced snapshot"
        )
        return fallback
      }

      return []
    }
    set {
      exclusions = newValue.isEmpty ? nil : (try? kCanonicalJSONEncoder.encode(newValue))
    }
  }

  /// Decoded date-specific supplements
  internal var decodedDateSpecificSupplements: [String: CustomSupplementsData] {
    get {
      guard let data: Data = dateSpecificSupplements else {
        return [:]
      }
      if let decoded = try? kSyncJSONDecoder.decode(
        [String: CustomSupplementsData].self,
        from: data
      ) {
        return decoded
      }

      if let snapshot = RecurringShiftServerSnapshot.decode(from: lastSyncedSnapshot),
        let fallback = snapshot.dateSpecificSupplements.flatMap({ supplements in
          try? kSyncJSONDecoder.decode([String: CustomSupplementsData].self, from: supplements)
        })
      {
        syncLogger.warning(
          """
          Recovered corrupt dateSpecificSupplements for recurring shift \(self.id) from last synced snapshot
          """
        )
        return fallback
      }

      return [:]
    }
    set {
      dateSpecificSupplements =
        newValue.isEmpty ? nil : (try? kCanonicalJSONEncoder.encode(newValue))
    }
  }

  /// Decoded date-specific pause windows
  internal var decodedDateSpecificPauseWindows: DateSpecificPauseWindows {
    get {
      guard let data: Data = dateSpecificPauseWindows else {
        return [:]
      }
      if let decoded = try? kSyncJSONDecoder.decode(DateSpecificPauseWindows.self, from: data),
        let normalized = PauseWindowSupport.normalize(decoded)
      {
        return normalized
      }

      if let snapshot = RecurringShiftServerSnapshot.decode(from: lastSyncedSnapshot),
        let fallback = snapshot.dateSpecificPauseWindows.flatMap({ pauseWindows in
          try? kSyncJSONDecoder.decode(DateSpecificPauseWindows.self, from: pauseWindows)
        }),
        let normalized = PauseWindowSupport.normalize(fallback)
      {
        syncLogger.warning(
          """
          Recovered corrupt dateSpecificPauseWindows for recurring shift \(self.id) from last synced snapshot
          """
        )
        return normalized
      }

      return [:]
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
      guard let data: Data = dateSpecificNotes else {
        return [:]
      }
      if let decoded = try? kSyncJSONDecoder.decode([String: String].self, from: data),
        let normalized = ShiftNoteSupport.normalizeDateSpecificNotes(decoded)
      {
        return normalized
      }

      if let snapshot = RecurringShiftServerSnapshot.decode(from: lastSyncedSnapshot),
        let fallback = snapshot.dateSpecificNotes.flatMap({ notes in
          try? kSyncJSONDecoder.decode([String: String].self, from: notes)
        }),
        let normalized = ShiftNoteSupport.normalizeDateSpecificNotes(fallback)
      {
        syncLogger.warning(
          """
          Recovered corrupt dateSpecificNotes for recurring shift \(self.id) from last synced snapshot
          """
        )
        return normalized
      }

      return [:]
    }
    set {
      dateSpecificNotes = ShiftNoteSupport.normalizeDateSpecificNotes(newValue).flatMap { notes in
        try? kCanonicalJSONEncoder.encode(notes)
      }
    }
  }
}
