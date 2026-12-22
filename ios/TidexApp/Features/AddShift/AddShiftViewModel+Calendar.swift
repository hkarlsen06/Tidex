import AppIntents
import Combine
import Foundation
import Observation
import SwiftUI
import os.log

extension AddShiftViewModel {

  // MARK: - Private Helpers

  func reconcileSelectedJob() {
    guard !activeJobs.isEmpty else {
      selectedJobId = nil
      return
    }

    if let selectedJobId, activeJobs.contains(where: { $0.id == selectedJobId }) {
      return
    }

    selectedJobId =
      activeJobs.first(where: \.is_default)?.id
      ?? activeJobs.first?.id
  }

  func jobRequiringPaySetupForCurrentSelection() -> Job? {
    guard let jobId = effectiveSelectedJobId else {
      return nil
    }
    guard !configuredJobIds.contains(jobId) else {
      return nil
    }
    return activeJobs.first { $0.id == jobId }
  }

  private func snapshotsForJob(_ jobId: String?) -> [WageSnapshot] {
    guard let jobId else {
      return cachedSnapshots
    }

    let jobSnapshots = cachedSnapshots.filter { $0.job_id == jobId }
    if !jobSnapshots.isEmpty {
      return jobSnapshots
    }

    // Rollout fallback for legacy local rows that may not yet have job_id populated.
    // Nil job rows are treated as default-job rows only.
    // swiftlint:disable:next explicit_type_interface
    let defaultJobId = activeJobs.first(where: \.is_default)?.id
    if defaultJobId == jobId {
      return cachedSnapshots.filter { $0.job_id == nil }
    }

    return []
  }

  func snapshotForDate(_ dateISO: String, jobId: String?) -> WageSnapshot? {
    SnapshotsService.snapshotForDate(dateISO, from: snapshotsForJob(jobId))
  }

  private func payoutSchedule(for jobId: String?) -> PayoutSchedule {
    PayoutSchedule(
      job: jobId.flatMap { id in activeJobs.first { $0.id == id } },
      fallbackPayrollDay: cachedSettings?.effectivePayrollDay ?? 1
    )
  }

  /// Format Date to HH:mm string
  func formatTimeAsHHmm(_ date: Date) -> String {
    date.toHourMinuteString()
  }

  /// Compute earnings for a single date (net + gross)
  /// Uses wage snapshot from shift date, tax snapshot from payout date (shift month + 1)
  func computeEarningsForDate(_ dateISO: String) -> CalendarEarningsData? {
    // Multi-job users must choose a workplace before previews become job-scoped.
    // Until then, cells keep the checkmark-only selected style.
    if requiresExplicitJobSelection, selectedJobId == nil {
      return nil
    }

    let jobId = effectiveSelectedJobId
    guard let jobId, configuredJobIds.contains(jobId) else {
      return nil
    }

    // Wage/supplements from shift date
    let wageSnapshot = snapshotForDate(dateISO, jobId: jobId)

    // Tax settings from the payout date of the job's pay period
    let payoutDate = payoutSchedule(for: jobId).payoutDate(for: dateISO)
    let taxSnapshot = snapshotForDate(payoutDate, jobId: jobId)

    let shift = ShiftRow(
      id: "preview-\(dateISO)",
      user_id: nil,
      job_id: jobId,
      shift_date: dateISO,
      start_time: startTimeString,
      end_time: endTimeString,
      custom_supplements: nil
    )

    let computed = PayrollCalculator.computeShift(shift, snapshot: wageSnapshot)
    let tax = PayoutTaxSettings(
      snapshot: taxSnapshot, payoutDate: payoutDate,
      job: activeJobs.first { $0.id == jobId }, settings: cachedSettings)
    return CalendarEarningsData(gross: computed.gross, tax: tax)
  }

  nonisolated static func makeCalendarDisplayData(
    year: Int,
    month: Int,
    shifts: [ShiftRow],
    recurringShifts: [RecurringShiftRow]
  ) -> CalendarDisplayData {
    var existingDates = Set<String>()
    var shiftTimesByDate: [String: [(start: String, end: String)]] = [:]

    for shift in shifts {
      existingDates.insert(shift.shift_date)
      shiftTimesByDate[shift.shift_date, default: []].append(
        (start: shift.start_time, end: shift.end_time)
      )
    }

    for recurring in recurringShifts {
      let virtualShifts = RecurringShiftGenerator.generateVirtualShiftsForMonth(
        year: year,
        month: month,
        recurring: recurring
      )

      for virtualShift in virtualShifts {
        existingDates.insert(virtualShift.date)
        shiftTimesByDate[virtualShift.date, default: []].append(
          (start: recurring.cleanStartTime, end: recurring.cleanEndTime)
        )
      }
    }

    return CalendarDisplayData(
      existingShiftDates: existingDates,
      existingShiftHours: buildExistingShiftHours(from: shiftTimesByDate),
      year: year,
      month: month,
      timestamp: Date()
    )
  }

  private nonisolated static func buildExistingShiftHours(
    from shiftTimesByDate: [String: [(start: String, end: String)]]
  ) -> [String: HoursData] {
    shiftTimesByDate.compactMapValues(HoursData.init(spanning:))
  }

  nonisolated static func computeConflictsAndPreviewsOffMain(
    _ input: ConflictsAndPreviewsComputationInput
  ) async -> ConflictsAndPreviewsComputationResult {
    await Task.detached(priority: .userInitiated) {
      Self.buildConflictsAndPreviews(input)
    }.value
  }

  private nonisolated static func buildConflictsAndPreviews(
    _ input: ConflictsAndPreviewsComputationInput
  ) -> ConflictsAndPreviewsComputationResult {
    let projectedRecurringDates: [String]? =
      input.mode == .recurring
      ? RecurringShiftProjector.generateDatesForCalendarDisplay(
        selectedDays: input.selectedDays,
        repeatInterval: input.repeatInterval,
        displayMonth: input.displayMonth,
        endCondition: input.endCondition
      ) : nil
    let datesToCheck = input.mode == .single ? input.selectedDates : projectedRecurringDates ?? []

    let conflicts =
      input.hasValidTimes && !datesToCheck.isEmpty
      ? ShiftConflictDetector.detectConflicts(
        dates: datesToCheck,
        startTime: input.startTime,
        endTime: input.endTime,
        existingShifts: input.existingShifts,
        existingRecurringShifts: input.existingRecurringShifts
      ) : []

    let displayed = input.displayMonth.yearMonth()
    let pricing = DraftShiftPricing.compute(
      year: displayed.year,
      month: displayed.month,
      shifts: input.existingShifts,
      recurring: input.existingRecurringShifts,
      draft: Self.pricingDraft(for: input),
      snapshots: input.snapshots,
      jobs: input.jobs,
      settings: input.settings
    )

    return ConflictsAndPreviewsComputationResult(
      projectedRecurringDates: projectedRecurringDates,
      conflictDates: conflicts,
      pricing: pricing
    )
  }

  private nonisolated static func pricingDraft(
    for input: ConflictsAndPreviewsComputationInput
  ) -> DraftShiftPricing.Draft {
    let context = EarningsComputationContext(
      requiresExplicitJobSelection: input.requiresExplicitJobSelection,
      selectedJobId: input.selectedJobId,
      effectiveJobId: input.effectiveJobId,
      snapshots: input.snapshots,
      jobs: input.jobs,
      configuredJobIds: input.configuredJobIds,
      settings: input.settings
    )
    guard input.hasValidTimes, let jobId = Self.previewableJobId(in: context) else { return .none }

    switch input.mode {
    case .single:
      return .shifts(
        input.selectedDates.map {
          DraftShiftPricing.draftShift(
            date: $0, startTime: input.startTime, endTime: input.endTime, jobId: jobId)
        })

    case .recurring:
      return .pattern(
        DraftShiftPricing.draftPattern(
          startTime: input.startTime, endTime: input.endTime, jobId: jobId,
          repeatInterval: input.repeatInterval, selectedDays: input.selectedDays,
          endCondition: input.endCondition))

    case .events:
      return .none
    }
  }

  /// The job to preview earnings for, or nil when no configured job is selected.
  private nonisolated static func previewableJobId(in context: EarningsComputationContext)
    -> String?
  {
    if context.requiresExplicitJobSelection, context.selectedJobId == nil {
      return nil
    }
    guard let effectiveJobId = context.effectiveJobId,
      context.configuredJobIds.contains(effectiveJobId)
    else {
      return nil
    }
    return effectiveJobId
  }

  nonisolated static func computeEarningsForDate(
    _ dateISO: String,
    startTime: String,
    endTime: String,
    context: EarningsComputationContext
  ) -> CalendarEarningsData? {
    guard let effectiveJobId = Self.previewableJobId(in: context) else {
      return nil
    }

    let wageSnapshot = Self.snapshotForDate(
      dateISO,
      jobId: effectiveJobId,
      snapshots: context.snapshots,
      jobs: context.jobs
    )

    let payoutDate = Self.payoutSchedule(
      for: effectiveJobId,
      jobs: context.jobs,
      settings: context.settings
    ).payoutDate(for: dateISO)
    let taxSnapshot = Self.snapshotForDate(
      payoutDate,
      jobId: effectiveJobId,
      snapshots: context.snapshots,
      jobs: context.jobs
    )

    let shift = ShiftRow(
      id: "preview-\(dateISO)",
      user_id: nil,
      job_id: effectiveJobId,
      shift_date: dateISO,
      start_time: startTime,
      end_time: endTime,
      custom_supplements: nil
    )

    let computed = PayrollCalculator.computeShift(shift, snapshot: wageSnapshot)
    let tax = PayoutTaxSettings(
      snapshot: taxSnapshot, payoutDate: payoutDate,
      job: context.jobs.first { $0.id == effectiveJobId }, settings: context.settings)
    return CalendarEarningsData(gross: computed.gross, tax: tax)
  }

  private nonisolated static func snapshotsForJob(
    _ jobId: String?,
    snapshots: [WageSnapshot],
    jobs: [Job]
  ) -> [WageSnapshot] {
    guard let jobId else {
      return snapshots
    }

    let jobSnapshots = snapshots.filter { $0.job_id == jobId }
    if !jobSnapshots.isEmpty {
      return jobSnapshots
    }

    // swiftlint:disable:next explicit_type_interface
    let defaultJobId = jobs.first(where: \.is_default)?.id
    if defaultJobId == jobId {
      return snapshots.filter { $0.job_id == nil }
    }

    return []
  }

  nonisolated static func snapshotForDate(
    _ dateISO: String,
    jobId: String?,
    snapshots: [WageSnapshot],
    jobs: [Job]
  ) -> WageSnapshot? {
    SnapshotsService.snapshotForDate(
      dateISO,
      from: snapshotsForJob(jobId, snapshots: snapshots, jobs: jobs)
    )
  }

  private nonisolated static func payoutSchedule(
    for jobId: String?,
    jobs: [Job],
    settings: UserSettings?
  ) -> PayoutSchedule {
    PayoutSchedule(
      job: jobId.flatMap { id in jobs.first { $0.id == id } },
      fallbackPayrollDay: settings?.effectivePayrollDay ?? 1
    )
  }

  /// Default start time (09:00)
  private static func defaultStartTime() -> Date {
    let calendar = Calendar.gregorianCurrent
    var components = calendar.dateComponents([.year, .month, .day], from: Date())
    components.hour = Self.defaultStartHour
    components.minute = 0
    return calendar.date(from: components) ?? Date()
  }

  /// Default end time (17:00)
  private static func defaultEndTime() -> Date {
    let calendar = Calendar.gregorianCurrent
    var components = calendar.dateComponents([.year, .month, .day], from: Date())
    components.hour = Self.defaultEndHour
    components.minute = 0
    return calendar.date(from: components) ?? Date()
  }

  static func defaultEventDate() -> Date {
    Calendar.gregorianCurrent.startOfDay(for: Date())
  }

  static func defaultEventReminderAnchorTime() -> Date {
    let calendar = Calendar.gregorianCurrent
    let baseDate = Date()
    return calendar.date(
      bySettingHour: Self.defaultStartHour,
      minute: 0,
      second: 0,
      of: baseDate
    ) ?? baseDate
  }
}
