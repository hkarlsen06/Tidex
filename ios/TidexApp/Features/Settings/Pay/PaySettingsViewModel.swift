import Foundation
import Observation
import os.log

private let logger = Logger(subsystem: "com.tidex.app", category: "PaySettingsViewModel")

// MARK: - Sheets

enum PaySettingsPresentation: Identifiable {
  case editor(WageEditorRoute)
  /// The read-only detail of one history entry.
  case entry(WageSnapshot)
  case changePayday
  /// The detail of one recorded payday change.
  case paydayChange(PaydayTimeline.Change)

  var id: String {
    switch self {
    case .editor(let route): route.id
    case .entry(let snapshot): "entry-\(snapshot.id)"
    case .changePayday: "change-payday"
    case .paydayChange(let change): "payday-\(change.effectiveFromWindowStart)"
    }
  }
}

// MARK: - Pay Settings ViewModel

/// ViewModel for the Pay Settings screen
/// Manages wage snapshots (timeline) and global pay settings
@MainActor
@Observable
final class PaySettingsViewModel {

  // MARK: - Published State

  /// Raw snapshots from repository (ordered by from_date DESC)
  private(set) var snapshots: [WageSnapshot] = []

  /// Processed timeline entries for display
  private(set) var timelineEntries: [WageTimelineEntry] = []

  var reviewDate: Date

  /// Global user settings
  private(set) var globalSettings: UserSettings?

  /// Loading state
  var isLoading = true

  /// Error message to display
  var errorMessage: String?
  /// Optional specific title for the current error alert.
  var errorTitle: String?

  /// Whether a job-level action is currently being applied.
  private(set) var isProcessingJobAction = false

  /// Active jobs for job-scoped timeline filtering.
  private(set) var activeJobs: [Job] = []
  /// Whether the user has archived workplaces.
  private(set) var hasArchivedJobs = false

  /// Selected job for this screen's wage timeline.
  private(set) var selectedJobId: String?
  /// Whether the selected active job has the required baseline wage snapshot.
  private(set) var isSelectedJobConfigured = false
  /// True when a previously selected entry job is no longer active and user must choose again.
  private(set) var requiresJobReselection = false

  // MARK: - Currency

  /// User's current currency
  var userCurrency: String {
    selectedJob?.currency ?? globalSettings?.currency ?? "kr"
  }

  /// Whether any snapshot uses tariff (wage_level is set)
  var hasTariffSnapshots: Bool {
    snapshots.contains { $0.wage_level != nil || $0.tariff_type_id != nil }
  }

  /// Whether the selected job can change currency.
  var canChangeCurrency: Bool {
    !hasTariffSnapshots
  }

  // MARK: - Sheets

  var presentedSheet: PaySettingsPresentation?

  // MARK: - Delete Confirmation State

  /// Whether delete confirmation dialog is showing
  var showingDeleteConfirmation = false

  /// Snapshot pending deletion
  private(set) var snapshotToDelete: WageSnapshot?

  /// Number of shifts affected by deletion
  private(set) var affectedShiftCount = 0

  // MARK: - Dependencies

  private let snapshotsRepository = SnapshotsRepository.shared
  private let settingsRepository = SettingsRepository.shared
  private let shiftsRepository = ShiftsRepository.shared
  private let jobsRepository = JobsRepository.shared

  private var userId: String?
  private var pendingInitialSelectedJobId: String?

  // MARK: - Init

  init(initialSelectedJobId: String? = nil, initialDate: Date = Date()) {
    pendingInitialSelectedJobId = initialSelectedJobId
    reviewDate = initialDate
  }

  // MARK: - Load Data

  /// Load all data for the pay settings screen
  func loadData() async {
    isLoading = true
    clearError()

    do {
      let userId = try await resolveUserIdForLocalData()
      self.userId = userId
      let jobs = jobsRepository.getActiveJobs(for: userId)
      activeJobs = jobs
      hasArchivedJobs = jobsRepository.getNonDeletedJobs(for: userId).contains {
        $0.archived_at != nil
      }
      applySelection(from: jobs)

      // Load snapshots and settings
      if let selectedJobId {
        snapshots = snapshotsRepository.getSnapshots(for: userId, jobId: selectedJobId)
      } else {
        snapshots = []
      }
      updateSelectedJobConfiguration()
      globalSettings = settingsRepository.getSettings(for: userId)

      // Process timeline entries
      processTimelineEntries()

      logger.info("Loaded \(self.snapshots.count) snapshots for pay settings")
    } catch {
      logger.error("Failed to load pay settings: \(error.localizedDescription)")
      errorMessage = ErrorTranslations.translate(error, fallback: .settingsPayErrorLoadFailed)
    }

    isLoading = false
  }

  /// Refresh data after changes
  func refreshData() {
    guard let userId = currentLocalUserId() else { return }

    let jobs = jobsRepository.getActiveJobs(for: userId)
    activeJobs = jobs
    hasArchivedJobs = jobsRepository.getNonDeletedJobs(for: userId).contains {
      $0.archived_at != nil
    }
    applySelection(from: jobs)

    if let selectedJobId {
      snapshots = snapshotsRepository.getSnapshots(for: userId, jobId: selectedJobId)
    } else {
      snapshots = []
    }
    updateSelectedJobConfiguration()
    globalSettings = settingsRepository.getSettings(for: userId)
    processTimelineEntries()
  }

  private func updateSelectedJobConfiguration() {
    isSelectedJobConfigured = selectedJobId != nil && snapshots.contains(where: \.isBaseline)
  }

  private func applySelection(from jobs: [Job]) {
    if let forcedJobId = pendingInitialSelectedJobId {
      pendingInitialSelectedJobId = nil

      if jobs.contains(where: { $0.id == forcedJobId }) {
        selectedJobId = forcedJobId
        requiresJobReselection = false
        return
      }

      // A calculation link must never silently open a different workplace's settings.
      selectedJobId = nil
      requiresJobReselection = true
      return
    }

    if requiresJobReselection, selectedJobId == nil { return }

    if let selectedJobId, jobs.contains(where: { $0.id == selectedJobId }) {
      requiresJobReselection = false
      return
    }

    selectedJobId =
      jobs.first(where: \.is_default)?.id
      ?? jobs.first?.id
    requiresJobReselection = false
  }

}

// MARK: - Job Selection and Snapshot Editing

extension PaySettingsViewModel {
  var shouldRequireJobReselectionSheet: Bool {
    requiresJobReselection && !activeJobs.isEmpty && selectedJobId == nil
  }

  var shouldShowWorkplaceHeader: Bool {
    selectedJob != nil
  }

  var selectedJobName: String? {
    guard let selectedJobId else { return nil }
    return activeJobs.first(where: { $0.id == selectedJobId })?.name
  }

  var selectedJob: Job? {
    guard let selectedJobId else { return nil }
    return activeJobs.first(where: { $0.id == selectedJobId })
  }

  var isSelectedJobDefault: Bool {
    selectedJob?.is_default == true
  }

  var shouldShowUseAsStandardAction: Bool {
    guard let selectedJob else { return false }
    return !selectedJob.is_default
  }

  var canSetSelectedJobAsDefault: Bool {
    shouldShowUseAsStandardAction && isSelectedJobConfigured
  }

  var canArchiveSelectedJob: Bool {
    guard let selectedJob else { return false }
    return !selectedJob.is_default && activeJobs.count > 1
  }

  var selectedJobManagementHint: String? {
    guard let selectedJob else { return nil }

    if !isSelectedJobConfigured, !selectedJob.is_default {
      return String(localized: .settingsPayJobActionsSetupHint)
    }

    if activeJobs.count <= 1 {
      return String(localized: .settingsPayJobActionsLastJobHint)
    }

    if selectedJob.is_default {
      return String(localized: .settingsPayJobActionsDefaultHint)
    }

    return nil
  }

  private func currentLocalUserId() -> String? {
    if let userId {
      return userId
    }

    guard let offlineUserId = AuthSessionManager.shared.offlineUserIdFallback() else {
      return nil
    }

    userId = offlineUserId
    logger.info("Using offline user id fallback for pay settings")
    return offlineUserId
  }

  private func resolveUserIdForLocalData() async throws -> String {
    do {
      return try await AuthSessionManager.shared.getUserId()
    } catch {
      guard AuthSessionManager.shared.isTransientSessionResolutionError(error) else {
        throw error
      }

      if let offlineUserId = AuthSessionManager.shared.offlineUserIdFallback() {
        logger.info("Using offline user id fallback for pay settings")
        return offlineUserId
      }

      throw error
    }
  }

  var jobNeedingSetupBeforeAddingSecond: Job? {
    guard activeJobs.count == 1 else { return nil }
    return activeJobs.first
  }

  var selectedJobPayrollDay: Int {
    selectedJob?.payroll_day ?? 1
  }

  var selectedJobHalfTaxMonth: Int? {
    selectedJob?.half_tax_month
  }

  var selectedJobPayPeriod: PayPeriod {
    selectedJob?.pay_period ?? .calendarMonth
  }

  var selectedJobPayoutSchedule: PayoutSchedule {
    PayoutSchedule(job: selectedJob, fallbackPayrollDay: selectedJobPayrollDay)
  }

  var selectedJobPaydayTimeline: PaydayTimeline {
    PaydayTimeline(payrollDay: selectedJobPayrollDay, history: selectedJob?.payday_history ?? [])
  }

  /// Two-weekly pay has its paydays from the pay period, so it has no monthly payday to change.
  var canChangePayday: Bool {
    selectedJob != nil && !selectedJobPayPeriod.isBiweekly
  }

  /// Wage entries and, for monthly pay, payday changes.
  var historyItems: [PayHistoryItem] {
    PayHistoryItem.merged(
      wage: timelineEntries,
      payday: canChangePayday ? selectedJobPaydayTimeline.changes : [],
      today: Date().toISODateString())
  }

  func selectJob(_ jobId: String) {
    guard selectedJobId != jobId else { return }
    requiresJobReselection = false
    selectedJobId = jobId
    refreshData()
  }

  func resolveRequiredJobSelection(_ jobId: String) {
    guard activeJobs.contains(where: { $0.id == jobId }) else { return }
    requiresJobReselection = false
    selectedJobId = jobId
    refreshData()
  }

  func setSelectedJobAsDefault() async {
    guard let userId = currentLocalUserId() else {
      errorMessage = String(localized: .settingsPayErrorNotAuthenticated)
      return
    }
    guard let selectedJob else {
      errorMessage = String(localized: .settingsPayErrorLoadFailed)
      return
    }
    guard canSetSelectedJobAsDefault else {
      if let selectedJobManagementHint {
        errorMessage = selectedJobManagementHint
      }
      return
    }

    isProcessingJobAction = true
    defer { isProcessingJobAction = false }

    do {
      try await jobsRepository.setDefaultJob(userId: userId, jobId: selectedJob.id)
      refreshData()
      notifyDashboardDataChanged()
      Haptics.play(.success)
    } catch {
      logger.error("Failed to set selected job as default: \(error.localizedDescription)")
      errorMessage = ErrorTranslations.translate(error)
    }
  }

  func archiveSelectedJob() async -> Bool {
    guard let userId = currentLocalUserId() else {
      errorMessage = String(localized: .settingsPayErrorNotAuthenticated)
      return false
    }
    guard let selectedJob else {
      errorMessage = String(localized: .settingsPayErrorLoadFailed)
      return false
    }
    guard canArchiveSelectedJob else {
      if let selectedJobManagementHint {
        errorMessage = selectedJobManagementHint
      }
      return false
    }

    isProcessingJobAction = true
    defer { isProcessingJobAction = false }

    do {
      try await jobsRepository.archiveJob(userId: userId, jobId: selectedJob.id)
      // Keep this job visible during dismissal instead of selecting another active job.
      notifyDashboardDataChanged()
      Haptics.play(.success)
      return true
    } catch {
      logger.error("Failed to archive selected job: \(error.localizedDescription)")
      errorMessage = ErrorTranslations.translate(error)
      return false
    }
  }

  func completePaySetup(for job: Job, input: JobPaySetupInput) async -> Bool {
    guard let userId = currentLocalUserId() else {
      errorMessage = String(localized: .settingsPayErrorNotAuthenticated)
      return false
    }

    do {
      let configuredJob = try await jobsRepository.completePaySetup(
        userId: userId,
        jobId: job.id,
        currency: input.currency,
        payrollDay: input.payrollDay,
        halfTaxMonth: input.halfTaxMonth,
        monthlyGoal: job.monthly_goal,
        baselineSnapshot: input.baselineSnapshot
      )
      requiresJobReselection = false
      selectedJobId = configuredJob.id
      refreshData()
      notifyDashboardDataChanged()
      Haptics.play(.success)
      return true
    } catch {
      logger.error("Failed to complete job pay setup: \(error.localizedDescription)")
      errorMessage = ErrorTranslations.translate(error)
      return false
    }
  }

  func updateSelectedJobMetadata(name: String, color: String?) async -> Bool {
    guard let userId = currentLocalUserId() else {
      errorMessage = String(localized: .settingsPayErrorNotAuthenticated)
      return false
    }
    guard let selectedJobId else {
      errorMessage = String(localized: .settingsPayErrorLoadFailed)
      return false
    }

    do {
      guard
        try await jobsRepository.updateJob(
          userId: userId,
          jobId: selectedJobId,
          name: name,
          color: color
        ) != nil
      else {
        errorMessage = String(localized: .settingsPayErrorLoadFailed)
        return false
      }

      refreshData()
      notifyDashboardDataChanged()
      Haptics.play(.success)
      return true
    } catch {
      logger.error("Failed to update selected job metadata: \(error.localizedDescription)")
      errorMessage = ErrorTranslations.translate(error)
      return false
    }
  }

  func updateCurrency(_ value: String) async {
    guard let userId = currentLocalUserId() else {
      errorMessage = String(localized: .settingsPayErrorNotAuthenticated)
      return
    }
    guard let selectedJob else {
      errorMessage = String(localized: .settingsPayErrorLoadFailed)
      return
    }
    guard selectedJob.currency != value else { return }
    guard canChangeCurrency else { return }

    do {
      guard
        try await jobsRepository.updateJobCurrency(
          userId: userId,
          jobId: selectedJob.id,
          currency: value
        ) != nil
      else {
        errorMessage = String(localized: .settingsPayErrorLoadFailed)
        return
      }

      refreshData()
      notifyDashboardDataChanged()
      Haptics.play(.success)
    } catch {
      logger.error("Failed to update selected job currency: \(error.localizedDescription)")
      errorMessage = ErrorTranslations.translate(error)
    }
  }

  // MARK: - Timeline Processing

  private func processTimelineEntries() {
    timelineEntries = WageTimelineProcessor.processSnapshots(
      snapshots,
      locale: Locale.appLocale,
      currency: userCurrency
    )
  }

  // MARK: - Sheets

  /// A new change for one section, from the date the current pay card shows.
  func openChange(_ section: WageSnapshotEditorSection) {
    clearError()
    let context = PaySettingsContext(
      workDate: reviewDate, snapshots: snapshots, schedule: selectedJobPayoutSchedule,
      halfTaxMonth: selectedJobHalfTaxMonth)
    presentedSheet = .editor(.change(section, from: context.defaultChangeDate(for: section)))
  }

  func openEntry(_ snapshot: WageSnapshot) {
    clearError()
    presentedSheet = .entry(snapshot)
  }

  func correctEntry(_ snapshot: WageSnapshot) {
    clearError()
    presentedSheet = .editor(.correct(snapshot))
  }

  func openPaydayChange() {
    guard canChangePayday else { return }
    clearError()
    presentedSheet = .changePayday
  }

  func openPaydayEntry(_ change: PaydayTimeline.Change) {
    clearError()
    presentedSheet = .paydayChange(change)
  }

  func closeSheet() {
    presentedSheet = nil
  }

  func timelineEntry(for snapshot: WageSnapshot) -> WageTimelineEntry? {
    timelineEntries.first { $0.id == snapshot.id }
  }

  private func notifyDashboardDataChanged() {
    NotificationCenter.default.postShiftsDidChange(context: .fullReload)
  }

  /// Refresh the UI after a snapshot was created, updated or deleted.
  private func finishSnapshotChange() {
    refreshData()
    notifyDashboardDataChanged()
    Haptics.play(.success)
    closeSheet()
  }

  // MARK: - Saving Changes

  /// Stores an edit from the pay editor. The planner decides which entries it creates or
  /// updates, so later entries that copied an old value follow the change.
  func saveChange(target: WageChangeTarget, settings: WageSnapshotEditorInput) async -> Bool {
    guard let userId = currentLocalUserId() else {
      errorMessage = String(localized: .settingsPayErrorNotAuthenticated)
      return false
    }

    let writes: [WageSnapshotWrite]
    do {
      writes = try WageChangePlanner.writes(for: target, settings: settings, in: snapshots)
    } catch {
      errorMessage =
        error == .dateTaken
        ? String(localized: .settingsPayErrorDateConflict)
        : String(localized: .settingsPayErrorUpdateFailed)
      return false
    }
    guard !writes.isEmpty else {
      closeSheet()
      return true
    }

    do {
      for write in writes {
        try await persist(write, userId: userId)
      }
    } catch {
      logger.error("Failed to save wage change: \(error.localizedDescription)")
      errorMessage = ErrorTranslations.translate(error, fallback: .settingsPayErrorUpdateFailed)
      refreshData()
      return false
    }

    finishSnapshotChange()
    logger.info("Saved wage change with \(writes.count) writes")
    return true
  }

  private func persist(_ write: WageSnapshotWrite, userId: String) async throws {
    switch write {
    case .create(let input):
      try await createSnapshot(userId: userId, input: input)
    case .update(let id, let input):
      guard try await persistSnapshotUpdate(id: id, input: input) else {
        throw WageChangePlanError.entryNotFound
      }
    }
  }

  private func createSnapshot(userId: String, input: WageSnapshotEditorInput) async throws {
    _ = try await snapshotsRepository.createSnapshot(
      userId: userId,
      jobId: selectedJobId,
      fromDate: input.fromDate,
      hourlyWage: input.hourlyWage,
      wageLevel: input.wageLevel,
      tariffTypeId: input.tariffTypeId,
      supplements: input.supplements,
      overtime: input.overtime,
      taxEnabled: input.taxEnabled,
      taxPercentage: input.taxPercentage,
      breakEnabled: input.breakEnabled,
      breakMethod: input.breakMethod.rawValue,
      breakThresholdHours: input.breakThresholdHours,
      breakDeductionMinutes: input.breakDeductionMinutes
    )
  }

  /// Saves the edited snapshot and returns false when it no longer exists.
  private func persistSnapshotUpdate(id: String, input: WageSnapshotEditorInput) async throws
    -> Bool
  {
    try await snapshotsRepository.updateSnapshot(
      id: id,
      jobId: selectedJobId,
      fromDate: input.fromDate,
      hourlyWage: input.hourlyWage,
      wageLevel: input.wageLevel,
      updateWageLevel: true,
      tariffTypeId: input.tariffTypeId,
      updateTariffTypeId: true,
      supplements: input.supplements,
      overtime: input.overtime,
      taxEnabled: input.taxEnabled,
      taxPercentage: input.taxPercentage,
      updateTaxPercentage: true,
      breakEnabled: input.breakEnabled,
      breakMethod: input.breakMethod.rawValue,
      breakThresholdHours: input.breakThresholdHours,
      breakDeductionMinutes: input.breakDeductionMinutes
    ) != nil
  }

  // MARK: - Delete Flow

  /// Request deletion of a snapshot (shows confirmation)
  func requestDelete(snapshot: WageSnapshot) {
    if snapshot.isBaseline {
      errorMessage = String(localized: .settingsPayErrorCannotDeleteBaseline)
      return
    }

    affectedShiftCount = shiftCount(for: snapshot)
    snapshotToDelete = snapshot
    showingDeleteConfirmation = true
  }

  /// Confirm and execute deletion
  func confirmDelete() async {
    guard let snapshot = snapshotToDelete, currentLocalUserId() != nil else {
      showingDeleteConfirmation = false
      snapshotToDelete = nil
      return
    }

    do {
      try await snapshotsRepository.deleteSnapshot(id: snapshot.id)

      finishSnapshotChange()

      logger.info("Deleted wage snapshot: \(snapshot.id)")
    } catch {
      logger.error("Failed to delete snapshot: \(error.localizedDescription)")
      errorMessage = ErrorTranslations.translate(error, fallback: .settingsPayErrorDeleteFailed)
      closeSheet()
    }

    showingDeleteConfirmation = false
    snapshotToDelete = nil
    affectedShiftCount = 0
  }

  /// Cancel deletion
  func cancelDelete() {
    showingDeleteConfirmation = false
    snapshotToDelete = nil
    affectedShiftCount = 0
  }

  // MARK: - Affected Shifts Calculation

  /// Shifts whose pay or tax uses this entry, so editing or deleting it recalculates them.
  func shiftCount(for snapshot: WageSnapshot) -> Int {
    guard let userId = currentLocalUserId() else { return 0 }

    // Get all shifts
    let effectiveJobId = snapshot.job_id ?? selectedJobId
    let shifts = shiftsRepository.getAllShifts(for: userId, jobId: effectiveJobId)

    return shifts.filter { shift in
      guard let date = Date.fromISODateString(shift.shift_date) else { return false }
      let context = PaySettingsContext(
        workDate: date, snapshots: snapshots, schedule: selectedJobPayoutSchedule,
        halfTaxMonth: selectedJobHalfTaxMonth)
      return context.wageSnapshot?.id == snapshot.id || context.taxSnapshot?.id == snapshot.id
    }.count
  }

  // MARK: - Global Settings Updates

  /// Saves a payday change or fix from the editor. An unchanged timeline saves nothing.
  func savePayday(_ timeline: PaydayTimeline) async -> Bool {
    guard let userId = currentLocalUserId(), let selectedJobId else {
      errorMessage = String(localized: .settingsPayErrorNotAuthenticated)
      return false
    }
    guard timeline != selectedJobPaydayTimeline else {
      closeSheet()
      return true
    }
    guard timeline.history.count <= PaydayChange.historyLimit else {
      errorMessage = String(localized: .settingsPayPaydayLimit(PaydayChange.historyLimit))
      return false
    }

    do {
      _ = try await jobsRepository.updateJobPayday(
        userId: userId, jobId: selectedJobId, timeline: timeline)
    } catch {
      logger.error("Failed to save payday: \(error.localizedDescription)")
      errorMessage = ErrorTranslations.translate(error, fallback: .settingsPayErrorSaveFailed)
      return false
    }

    refreshData()
    notifyDashboardDataChanged()
    Haptics.play(.success)
    closeSheet()
    return true
  }

  /// A failure closes the detail, so the error alert can show.
  func removePaydayChange(_ change: PaydayTimeline.Change) async {
    if !(await savePayday(selectedJobPaydayTimeline.removing(change))) {
      closeSheet()
    }
  }

  /// Update half tax month (immediate, no debounce needed for picker)
  func updateHalfTaxMonth(_ value: Int?) async {
    guard
      let userId = currentLocalUserId(),
      let selectedJobId,
      let selectedJob
    else { return }

    do {
      _ = try await jobsRepository.updateJobPaySettings(
        userId: userId,
        jobId: selectedJobId,
        payrollDay: selectedJob.payroll_day ?? 1,
        halfTaxMonth: value,
        monthlyGoal: selectedJob.monthly_goal,
        payPeriod: selectedJob.pay_period
      )

      refreshData()
      notifyDashboardDataChanged()
      logger.info("Updated half tax month to: \(value ?? 0)")
    } catch {
      logger.error("Failed to update half tax month: \(error.localizedDescription)")
      errorMessage = ErrorTranslations.translate(error, fallback: .settingsPayErrorSaveFailed)
    }
  }

  func updatePayPeriod(_ value: PayPeriod) async {
    guard
      let userId = currentLocalUserId(),
      let selectedJobId,
      let selectedJob
    else { return }

    do {
      _ = try await jobsRepository.updateJobPaySettings(
        userId: userId,
        jobId: selectedJobId,
        payrollDay: selectedJob.payroll_day ?? 1,
        halfTaxMonth: selectedJob.half_tax_month,
        monthlyGoal: selectedJob.monthly_goal,
        payPeriod: value.isCalendarMonth ? nil : value
      )

      refreshData()
      notifyDashboardDataChanged()
      logger.info("Updated pay period")
    } catch {
      logger.error("Failed to update pay period: \(error.localizedDescription)")
      errorMessage = ErrorTranslations.translate(error, fallback: .settingsPayErrorSaveFailed)
    }
  }

  // MARK: - Message Clearing

  func clearError() {
    errorMessage = nil
    errorTitle = nil
  }
}
