import Foundation
import SwiftData
import os.log

extension LocalStoreActor {

  // MARK: - Event Operations

  internal func upsertEvent(_ event: LocalEvent) throws {
    if let existing = try getEvent(id: event.id) {
      existing.startDate = event.startDate
      existing.endDate = event.endDate
      existing.isAllDay = event.isAllDay
      existing.startTime = event.startTime
      existing.endTime = event.endTime
      existing.note = event.note
      existing.serverUpdatedAt = event.serverUpdatedAt
      existing.serverRevision = event.serverRevision
      existing.serverDeletedAt = event.serverDeletedAt
      existing.syncStatusRaw = event.syncStatusRaw
      existing.dirtyFields = event.dirtyFields
      existing.lastSyncedSnapshot = event.lastSyncedSnapshot
      existing.localUpdatedAt = event.localUpdatedAt
      existing.conflictServerSnapshot = event.conflictServerSnapshot
    } else {
      modelContext.insert(event)
    }
  }

  internal func getEvent(id: String) throws -> LocalEvent? {
    let descriptor = FetchDescriptor<LocalEvent>(
      predicate: #Predicate { $0.id == id }
    )
    return try modelContext.fetch(descriptor).first
  }

  internal func getDirtyEvents(userId: String) throws -> [LocalEvent] {
    let descriptor = FetchDescriptor<LocalEvent>(
      predicate: #Predicate { event in
        event.userId == userId
          && (event.syncStatusRaw == "dirty" || event.syncStatusRaw == "pendingDelete"
            || (event.syncStatusRaw == "conflict" && event.serverRevision == 0))
      }
    )
    return try modelContext.fetch(descriptor)
  }

  internal func hasDirtyEvents(userId: String) throws -> Bool {
    var descriptor = FetchDescriptor<LocalEvent>(
      predicate: #Predicate { event in
        event.userId == userId
          && (event.syncStatusRaw == "dirty" || event.syncStatusRaw == "pendingDelete"
            || (event.syncStatusRaw == "conflict" && event.serverRevision == 0))
      }
    )
    descriptor.fetchLimit = 1
    return try !modelContext.fetch(descriptor).isEmpty
  }

  // swiftlint:disable:next function_parameter_count
  internal func createEvent(
    id: String? = nil,
    userId: String,
    startDate: Date,
    endDate: Date,
    isAllDay: Bool,
    startTime: String?,
    endTime: String?,
    note: String,
    notificationMinutesArray: [Int]? = nil,
    notificationAnchorTime: String? = nil
  ) throws -> EventRow {
    let resolvedId = id ?? UUID().lowercasedString

    if let existing = try getEvent(id: resolvedId), existing.userId == userId {
      return existing.toEventRow()
    }

    let now = Date()
    let dateFormatter = isoDateFormatter
    let trimmedNote = note.trimmingCharacters(in: .whitespacesAndNewlines)
    let normalizedReminderMinutes = LocalEvent.normalizedReminderMinutesOptional(
      notificationMinutesArray
    )
    let normalizedAnchorTime =
      isAllDay ? LocalEvent.normalizedAnchorTime(notificationAnchorTime) : nil

    let snapshot = EventServerSnapshot(
      startDate: dateFormatter.string(from: startDate),
      endDate: dateFormatter.string(from: endDate),
      isAllDay: isAllDay,
      startTime: startTime,
      endTime: endTime,
      note: trimmedNote,
      notificationMinutesArray: normalizedReminderMinutes,
      notificationAnchorTime: normalizedAnchorTime,
      updatedAt: now,
      revision: 0,
      deletedAt: nil
    )

    let allFields = EventField.allCases.map(\.rawValue)
    let dirtyFieldsData = (try? kCanonicalJSONEncoder.encode(allFields)) ?? Data()

    let localEvent = LocalEvent(
      id: resolvedId,
      userId: userId,
      startDate: startDate,
      endDate: endDate,
      isAllDay: isAllDay,
      startTime: startTime,
      endTime: endTime,
      note: trimmedNote,
      notificationMinutesArray: normalizedReminderMinutes ?? [],
      notificationAnchorTime: normalizedAnchorTime,
      serverUpdatedAt: now,
      serverRevision: 0,
      serverDeletedAt: nil,
      syncStatus: .dirty,
      dirtyFields: dirtyFieldsData,
      lastSyncedSnapshot: snapshot.encoded(),
      localUpdatedAt: now,
      conflictServerSnapshot: nil
    )

    modelContext.insert(localEvent)
    try modelContext.save()
    return localEvent.toEventRow()
  }

  // swiftlint:disable:next function_parameter_count
  internal func updateEvent(
    id: String,
    startDate: Date?,
    endDate: Date?,
    isAllDay: Bool?,
    startTime: String?,
    endTime: String?,
    note: String?,
    notificationMinutesArray: [Int]? = nil,
    notificationAnchorTime: String? = nil
  ) throws -> EventRow {
    guard let localEvent = try getEvent(id: id) else {
      throw LocalStoreWriteError.notFound
    }

    var newDirtyFields = localEvent.dirtyFieldKeys
    let now = Date()

    if let startDate, startDate != localEvent.startDate {
      localEvent.startDate = startDate
      newDirtyFields.insert(.startDate)
    }

    if let endDate, endDate != localEvent.endDate {
      localEvent.endDate = endDate
      newDirtyFields.insert(.endDate)
    }

    if let isAllDay, isAllDay != localEvent.isAllDay {
      localEvent.isAllDay = isAllDay
      newDirtyFields.insert(.isAllDay)
    }

    if startTime != localEvent.startTime {
      localEvent.startTime = startTime
      newDirtyFields.insert(.startTime)
    }

    if endTime != localEvent.endTime {
      localEvent.endTime = endTime
      newDirtyFields.insert(.endTime)
    }

    if let note {
      let trimmedNote = note.trimmingCharacters(in: .whitespacesAndNewlines)
      if trimmedNote != localEvent.note {
        localEvent.note = trimmedNote
        newDirtyFields.insert(.note)
      }
    }

    let resolvedIsAllDay = isAllDay ?? localEvent.isAllDay
    let normalizedReminderMinutes = LocalEvent.normalizedReminderMinutes(notificationMinutesArray)
    if normalizedReminderMinutes != localEvent.notificationMinutesArray {
      localEvent.notificationMinutesArray = normalizedReminderMinutes
      newDirtyFields.insert(.notificationMinutesArray)
    }

    let normalizedAnchorTime =
      resolvedIsAllDay ? LocalEvent.normalizedAnchorTime(notificationAnchorTime) : nil
    if normalizedAnchorTime != localEvent.notificationAnchorTime {
      localEvent.notificationAnchorTime = normalizedAnchorTime
      newDirtyFields.insert(.notificationAnchorTime)
    }

    localEvent.dirtyFieldKeys = newDirtyFields
    localEvent.localUpdatedAt = now

    if !newDirtyFields.isEmpty, localEvent.syncStatus == .clean {
      localEvent.syncStatus = .dirty
    }

    try modelContext.save()
    return localEvent.toEventRow()
  }

  internal func markEventPendingDelete(id: String) throws -> String {
    guard let localEvent = try getEvent(id: id) else {
      throw LocalStoreWriteError.notFound
    }

    localEvent.syncStatus = .pendingDelete
    localEvent.localUpdatedAt = Date()

    try modelContext.save()
    return localEvent.userId
  }
}
