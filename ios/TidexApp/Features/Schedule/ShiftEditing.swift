import Foundation
import os.log

private let logger = Logger(subsystem: "no.tidex.app", category: "ShiftEditing")

/// Writes shift and event edits to the store, for Home and Shifts. Each method returns the months
/// it changed. The view models keep their busy flags, and reload and notify after a write.
@MainActor
struct ShiftEditing {
  let shiftsRepository: ShiftsRepository
  let recurringShiftsRepository: RecurringShiftsRepository
  let eventsRepository: EventsRepository

  // MARK: - Shifts

  /// - Parameters:
  ///   - current: The shift as the screen shows it, or nil when it is not loaded.
  ///   - userId: Read only when an occurrence of a pattern becomes a shift of its own.
  func updateShift(
    _ edit: ShiftEditResult, current: ShiftRow?, userId: String?
  ) async throws -> ShiftChangeContext {
    guard let newDate = Date.fromISODateString(edit.shiftDate) else {
      throw ShiftSaveError.invalidDate
    }

    if edit.isVirtualShiftConversion {
      try await updateOccurrence(edit, current: current, newDate: newDate, userId: userId)
    } else {
      _ = try await shiftsRepository.updateShift(
        id: edit.shiftId,
        shiftDate: newDate,
        startTime: edit.startTime,
        endTime: edit.endTime,
        note: edit.note,
        noteWasEdited: edit.noteWasEdited,
        supplements: edit.supplements
      )
    }

    return .affecting(isoDates: [
      edit.shiftDate, edit.originalDate, current?.shift_date ?? edit.shiftDate,
    ])
  }

  /// Turns one day of a pattern into a shift of its own. An edit of only the note stays on the
  /// pattern, under that date.
  private func updateOccurrence(
    _ edit: ShiftEditResult, current: ShiftRow?, newDate: Date, userId: String?
  ) async throws {
    guard let recurringId = edit.recurringId, let userId else {
      logger.error("Missing recurringId or userId for virtual shift conversion")
      throw ShiftSaveError.missingRecurringInfo
    }

    let pattern = recurringShiftsRepository.getRecurringShift(id: recurringId)
    let note = edit.noteWasEdited ? edit.note : current?.note
    let hasTimeOrDateChanges =
      edit.shiftDate != current?.shift_date
      || edit.startTime != current.map { String($0.start_time.prefix(5)) }
      || edit.endTime != current.map { String($0.end_time.prefix(5)) }

    if !hasTimeOrDateChanges, !edit.supplements.isChanged, edit.noteWasEdited {
      var notes = pattern?.date_specific_notes ?? [:]
      notes[edit.originalDate] = note
      _ = try await recurringShiftsRepository.updateDateSpecificNotes(
        id: recurringId, dateSpecificNotes: notes)
      return
    }

    let rules = edit.replacementRules(from: pattern)
    try await RecurringOccurrenceConversion.run(
      createShift: {
        _ = try await shiftsRepository.createShift(
          userId: userId,
          jobId: current?.job_id ?? pattern?.job_id,
          shiftDate: newDate,
          startTime: edit.startTime,
          endTime: edit.endTime,
          note: note,
          customPauseWindows: rules.breaks,
          customSupplements: rules.supplements
        )
      },
      removeOccurrence: {
        try await recurringShiftsRepository.addExclusion(id: recurringId, date: edit.originalDate)
      },
      clearNote: {
        guard var notes = pattern?.date_specific_notes else { return }
        notes.removeValue(forKey: edit.originalDate)
        _ = try await recurringShiftsRepository.updateDateSpecificNotes(
          id: recurringId, dateSpecificNotes: notes)
      })
  }

  /// - Parameter current: The stored shift as the screen shows it, or nil when it is not loaded.
  func updatePause(
    _ edit: ShiftPauseEditResult, current: ShiftRow?
  ) async throws -> ShiftChangeContext {
    switch edit.target {
    case .standalone(let shiftId):
      _ = try await shiftsRepository.updateCustomPauseWindows(
        id: shiftId, customPauseWindows: edit.customPauseWindows)
      return .affecting(isoDate: current?.shift_date)

    case .recurringOccurrence(let recurringId, let date):
      guard let pattern = recurringShiftsRepository.getRecurringShift(id: recurringId) else {
        throw LocalStoreWriteError.notFound
      }

      var windows = pattern.date_specific_pause_windows ?? [:]
      windows[date] = PauseWindowSupport.normalize(edit.customPauseWindows)
      let saved = try await recurringShiftsRepository.updateDateSpecificPauseWindows(
        id: recurringId, dateSpecificPauseWindows: PauseWindowSupport.normalize(windows))
      guard saved != nil else { throw LocalStoreWriteError.notFound }
      return .affecting(isoDate: date)
    }
  }

  // MARK: - Events

  /// - Parameter current: The event as the screen shows it, or nil when it is not loaded.
  func updateEvent(
    _ edit: EventEditResult, current: EventRow?
  ) async throws -> ShiftChangeContext {
    guard
      let startDate = Date.fromISODateString(edit.startDate),
      let endDate = Date.fromISODateString(edit.endDate)
    else {
      throw ShiftsError.invalidEventDateRange
    }

    guard
      try await eventsRepository.updateEvent(
        id: edit.eventId,
        startDate: startDate,
        endDate: endDate,
        isAllDay: edit.isAllDay,
        startTime: edit.startTime,
        endTime: edit.endTime,
        note: edit.note,
        notificationMinutesArray: edit.notificationMinutesArray,
        notificationAnchorTime: edit.notificationAnchorTime
      ) != nil
    else {
      throw ShiftsError.eventNotFound
    }

    let changed = ShiftChangeContext.affecting(isoDateRangeStart: edit.startDate, end: edit.endDate)
    guard let current else { return changed }
    return changed.merging(
      .affecting(isoDateRangeStart: current.start_date, end: current.end_date))
  }
}
