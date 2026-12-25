import Combine
import Foundation
import Observation
import UIKit
import os.log  // swiftlint:disable:this sorted_imports

extension DashboardViewModel {

  func getRecurringShift(id: String) -> RecurringShiftRow? {  // swiftlint:disable:this explicit_acl type_contents_order
    recurringShiftsRepository.getRecurringShift(id: id)
  }

  func stopRecurringShiftAfterDate(recurringId: String, occurrenceDate: String) async throws {  // swiftlint:disable:this explicit_acl line_length type_contents_order
    guard !isUpdatingRecurringShift else { throw ShiftSaveError.alreadyInProgress }

    isUpdatingRecurringShift = true
    defer { isUpdatingRecurringShift = false }

    _ = try await recurringShiftsRepository.updateRecurringShift(
      id: recurringId,
      endCondition: .changed(.endDate(date: occurrenceDate))
    )

    resetDashboardDependencies(preservingDisplayJobs: true)
    await reloadFromLocal()
    notifyShiftsDidChange(context: .fullReload)
  }

  func getDisplayedShift(id: String) -> ShiftWithComputations? {  // swiftlint:disable:this explicit_acl line_length type_contents_order
    displayedMonthShifts.first(where: { $0.id == id })
  }

  // MARK: - Event Operations

  func updateEvent(_ editResult: EventEditResult) async throws {
    guard !isUpdatingEvent else { return }

    isUpdatingEvent = true
    defer { isUpdatingEvent = false }

    do {
      let changed = try await shiftEditing.updateEvent(
        editResult, current: displayedMonthEvents.first(where: { $0.id == editResult.eventId }))
      await reloadFromLocal()
      notifyShiftsDidChange(context: changed)
    } catch {
      dashboardViewModelLogger.error("❌ Failed to update event: \(error.localizedDescription)")
      throw error
    }
  }

  func deleteEvent(_ event: EventRow) async throws {  // swiftlint:disable:this explicit_acl type_contents_order
    guard !isDeletingEvent else { return }  // swiftlint:disable:this conditional_returns_on_newline

    isDeletingEvent = true
    defer { isDeletingEvent = false }

    try await eventsRepository.deleteEvent(id: event.id)
    await reloadFromLocal()
    notifyShiftsDidChange(
      context: .affecting(
        isoDateRangeStart: event.start_date,
        end: event.end_date
      ))  // swiftlint:disable:this multiline_arguments_brackets
  }

  /// End an active shift immediately using the current local device time.
  /// Uses the existing update pipeline so sync/reload behavior stays consistent.
  /// - Parameters:
  ///   - shift: The shift to end now
  ///   - now: Optional reference time for testing
  func endShiftNow(_ shift: ShiftWithComputations, at now: Date = Date()) async throws {  // swiftlint:disable:this explicit_acl line_length type_contents_order
    guard !isUpdatingShift else { return }  // swiftlint:disable:this conditional_returns_on_newline
    guard
      let endTime = ClockSessionRules.endNowTime(
        from: now, start: shift.startTime, shiftDate: shift.shiftDate)
    else {
      throw ClockError.invalidRange
    }

    ((UIApplication.shared.delegate as? AppDelegate) ?? AppDelegate.shared)?.endLiveActivity(
      for: shift.id)  // swiftlint:disable:this multiline_arguments_brackets

    let editResult = ShiftEditResult(  // swiftlint:disable:this explicit_type_interface
      shiftId: shift.id,
      shiftDate: shift.shiftDate,
      startTime: String(shift.startTime.prefix(5)),  // swiftlint:disable:this no_magic_numbers
      endTime: endTime,
      isVirtualShiftConversion: shift.isVirtual,
      recurringId: shift.shift.recurring_id,
      originalDate: shift.shiftDate
    )

    try await updateShift(editResult)
  }

  /// End a persisted (non-virtual) shift immediately.
  /// This is used by dashboard clock actions when an ongoing normal shift exists.
  func endShiftNow(_ shift: ShiftRow, at now: Date = Date()) async throws {  // swiftlint:disable:this explicit_acl line_length type_contents_order
    guard !isUpdatingShift else { return }  // swiftlint:disable:this conditional_returns_on_newline
    guard
      let endTime = ClockSessionRules.endNowTime(
        from: now, start: shift.start_time, shiftDate: shift.shift_date)
    else {
      throw ClockError.invalidRange
    }

    ((UIApplication.shared.delegate as? AppDelegate) ?? AppDelegate.shared)?.endLiveActivity(
      for: shift.id)  // swiftlint:disable:this multiline_arguments_brackets

    let editResult = ShiftEditResult(  // swiftlint:disable:this explicit_type_interface
      shiftId: shift.id,
      shiftDate: shift.shift_date,
      startTime: String(shift.start_time.prefix(5)),  // swiftlint:disable:this no_magic_numbers
      endTime: endTime,
      isVirtualShiftConversion: false,
      recurringId: nil,
      originalDate: shift.shift_date
    )

    try await updateShift(editResult)
  }

  /// Update a shift with new date/time values
  /// - Parameter editResult: The result from the shift edit form
  func updateShift(_ editResult: ShiftEditResult) async throws {
    // Prevent duplicate taps
    guard !isUpdatingShift else { throw ShiftSaveError.alreadyInProgress }

    isUpdatingShift = true
    defer { isUpdatingShift = false }

    do {
      let changed = try await shiftEditing.updateShift(
        editResult,
        current: displayedMonthShifts.first(where: { $0.id == editResult.shiftId })?.shift,
        userId: cachedUserId ?? AppCoordinator.shared.getCurrentUserId())
      await reloadFromLocal()
      notifyShiftsDidChange(context: changed)
    } catch {
      dashboardViewModelLogger.error("❌ Failed to update shift: \(error.localizedDescription)")
      throw error
    }
  }

  func updateShiftPause(_ editResult: ShiftPauseEditResult) async throws {
    guard !isUpdatingShift else { return }

    isUpdatingShift = true
    defer { isUpdatingShift = false }

    var current: ShiftRow?
    if case .standalone(let shiftId) = editResult.target {
      current = displayedMonthShifts.first(where: { $0.id == shiftId })?.shift
    }

    do {
      let changed = try await shiftEditing.updatePause(editResult, current: current)
      await reloadFromLocal()
      notifyShiftsDidChange(context: changed)
    } catch {
      dashboardViewModelLogger.error(
        "❌ Failed to update shift pause windows: \(error.localizedDescription)")
      throw error
    }
  }

  private var shiftEditing: ShiftEditing {
    ShiftEditing(
      shiftsRepository: shiftsRepository, recurringShiftsRepository: recurringShiftsRepository,
      eventsRepository: eventsRepository)
  }

  func ensureCachedUserId() async -> String? {  // swiftlint:disable:this type_contents_order
    if let cachedUserId, !cachedUserId.isEmpty {
      return cachedUserId
    }

    // Use session-derived user ID for clock actions to avoid stale settings/coordinator
    // values during reload/account-context transitions.
    cachedUserId = try? await getCurrentUserId()
    return cachedUserId
  }

  func defaultJobId(for userId: String) -> String? {  // swiftlint:disable:this type_contents_order
    if displayJobs.isEmpty {
      displayJobs = jobsRepository.getNonDeletedJobs(for: userId)
    }
    let activeJobs = displayJobs.filter { $0.archived_at == nil && $0.deleted_at == nil }  // swiftlint:disable:this explicit_type_interface line_length
    return activeJobs.first(where: \.is_default)?.id ?? activeJobs.first?.id
  }
}
