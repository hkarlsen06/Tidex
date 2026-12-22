import Foundation
import SwiftData
import os.log

private let logger = Logger(subsystem: "com.tidex.app", category: "JobsRepository")

@MainActor
final class JobsRepository {
  static let shared = JobsRepository()

  private let localStore: LocalStore
  private let syncCoordinator: SyncCoordinator
  private let snapshotsRepository: SnapshotsRepository

  private init(
    localStore: LocalStore? = nil,
    syncCoordinator: SyncCoordinator? = nil,
    snapshotsRepository: SnapshotsRepository? = nil
  ) {
    self.localStore = localStore ?? LocalStore.shared
    self.syncCoordinator = syncCoordinator ?? SyncCoordinator.shared
    self.snapshotsRepository = snapshotsRepository ?? SnapshotsRepository.shared
  }

  private func triggerSync(userId: String) {
    NotificationCenter.default.post(name: .workSetupDataDidChange, object: nil)
    Task {
      _ = await syncCoordinator.sync(reason: .localChange, userId: userId)
    }
  }

  private func usesTariffRates(_ snapshot: JobBaselineSnapshotInput) -> Bool {
    snapshot.wageLevel != nil || snapshot.tariffTypeId != nil
  }

  private func jobUsesTariffRates(userId: String, jobId: String) -> Bool {
    snapshotsRepository.getSnapshots(for: userId, jobId: jobId).contains {
      $0.wage_level != nil || $0.tariff_type_id != nil
    }
  }

  private func deletionDependencyCounts(
    userId: String,
    jobId: String
  ) throws -> JobDeletionDependencyCounts {
    let context = localStore.mainContext

    do {
      let userShiftDescriptor = FetchDescriptor<LocalUserShift>(
        predicate: #Predicate { shift in
          shift.userId == userId && shift.jobId == jobId && shift.serverDeletedAt == nil
        }
      )
      let userShiftCount = try context.fetch(userShiftDescriptor).filter {
        JobDeletionPolicy.shouldCountBlockingDependency(
          syncStatusRaw: $0.syncStatusRaw,
          serverRevision: $0.serverRevision,
          serverDeletedAt: $0.serverDeletedAt
        )
      }.count

      let recurringShiftDescriptor = FetchDescriptor<LocalRecurringShift>(
        predicate: #Predicate { shift in
          shift.userId == userId && shift.jobId == jobId && shift.serverDeletedAt == nil
        }
      )
      let recurringShiftCount = try context.fetch(recurringShiftDescriptor).filter {
        JobDeletionPolicy.shouldCountBlockingDependency(
          syncStatusRaw: $0.syncStatusRaw,
          serverRevision: $0.serverRevision,
          serverDeletedAt: $0.serverDeletedAt
        )
      }.count

      let payrollAdjustmentDescriptor = FetchDescriptor<LocalPayrollAdjustment>(
        predicate: #Predicate { adjustment in
          adjustment.userId == userId && adjustment.jobId == jobId
            && adjustment.serverDeletedAt == nil
        }
      )
      let payrollAdjustmentCount = try context.fetch(payrollAdjustmentDescriptor).filter {
        JobDeletionPolicy.shouldCountBlockingDependency(
          syncStatusRaw: $0.syncStatusRaw,
          serverRevision: $0.serverRevision,
          serverDeletedAt: $0.serverDeletedAt
        )
      }.count

      return JobDeletionDependencyCounts(
        userShifts: userShiftCount,
        recurringShifts: recurringShiftCount,
        payrollAdjustments: payrollAdjustmentCount
      )
    } catch {
      logger.error("Failed to count job dependencies: \(error.localizedDescription)")
      throw error
    }
  }

  private func usesTariffRates(_ snapshot: WageSnapshot) -> Bool {
    snapshot.wage_level != nil || snapshot.tariff_type_id != nil
  }

  func getAllJobs(
    for userId: String,
    includeArchived: Bool = false,
    includeDeleted: Bool = false
  ) -> [Job] {
    let context = localStore.mainContext
    let descriptor = FetchDescriptor<LocalJob>(
      predicate: #Predicate { job in
        job.userId == userId
      },
      sortBy: [SortDescriptor(\.sortOrder), SortDescriptor(\.name)]
    )

    do {
      return try context.fetch(descriptor)
        .filter { job in
          if job.syncStatusRaw == "pendingDelete" {
            return false
          }
          if !includeDeleted, job.deletedAt != nil {
            return false
          }
          if !includeArchived, job.archivedAt != nil {
            return false
          }
          return true
        }
        .map { $0.toJob() }
    } catch {
      logger.error("Failed to fetch jobs: \(error.localizedDescription)")
      return []
    }
  }

  func getActiveJobs(for userId: String) -> [Job] {
    getAllJobs(for: userId, includeArchived: false, includeDeleted: false)
  }

  /// Returns all non-deleted jobs, including archived jobs.
  /// Use for read/display contexts where archived jobs should still be visible.
  func getNonDeletedJobs(for userId: String) -> [Job] {
    getAllJobs(for: userId, includeArchived: true, includeDeleted: false)
  }

  func getDefaultJob(for userId: String) -> Job? {
    let context = localStore.mainContext
    let descriptor = FetchDescriptor<LocalJob>(
      predicate: #Predicate { job in
        job.userId == userId
          && job.deletedAt == nil
          && job.archivedAt == nil
          && job.isDefault == true
      },
      sortBy: [SortDescriptor(\.sortOrder), SortDescriptor(\.name)]
    )

    do {
      return try context.fetch(descriptor).first?.toJob()
    } catch {
      logger.error("Failed to fetch default job: \(error.localizedDescription)")
      return nil
    }
  }

  func getJob(id: String) -> Job? {
    let context = localStore.mainContext
    let descriptor = FetchDescriptor<LocalJob>(
      predicate: #Predicate { $0.id == id }
    )

    do {
      guard let localJob = try context.fetch(descriptor).first else {
        return nil
      }
      if localJob.syncStatusRaw == "pendingDelete" {
        return nil
      }
      return localJob.toJob()
    } catch {
      logger.error("Failed to fetch job by id: \(error.localizedDescription)")
      return nil
    }
  }

}

// MARK: - Creating and updating jobs

extension JobsRepository {
  // swiftlint:disable:next function_parameter_count
  func createJob(
    userId: String,
    name: String,
    color: String?,
    currency: String,
    payrollDay: Int?,
    halfTaxMonth: Int?,
    monthlyGoal: Int?,
    payPeriod: PayPeriod? = nil
  ) async throws -> Job {
    let trimmedName = name.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmedName.isEmpty else {
      throw JobsRepositoryError.jobNameEmpty
    }

    let activeJobs = getActiveJobs(for: userId)
    let nextSortOrder = (activeJobs.map(\.sort_order).max() ?? -1) + 1
    let shouldBeDefault = activeJobs.isEmpty

    let createdJob = try await localStore.storeActor.createJob(
      userId: userId,
      name: trimmedName,
      color: color,
      currency: currency,
      isDefault: shouldBeDefault,
      sortOrder: nextSortOrder,
      payrollDay: payrollDay ?? 15,
      halfTaxMonth: halfTaxMonth,
      payPeriod: payPeriod,
      monthlyGoal: monthlyGoal
    )

    logger.info("Created local job: \(createdJob.id)")
    triggerSync(userId: userId)
    return createdJob
  }

  private func createBaselineSnapshot(
    _ input: JobBaselineSnapshotInput, userId: String, jobId: String
  ) async throws {
    _ = try await snapshotsRepository.createSnapshot(
      userId: userId,
      jobId: jobId,
      fromDate: nil,
      hourlyWage: input.hourlyWage,
      wageLevel: input.wageLevel,
      tariffTypeId: input.tariffTypeId,
      supplements: input.supplements,
      overtime: input.overtime,
      taxEnabled: input.taxEnabled,
      taxPercentage: input.taxPercentage,
      breakEnabled: input.breakEnabled,
      breakMethod: input.breakMethod,
      breakThresholdHours: input.breakThresholdHours,
      breakDeductionMinutes: input.breakDeductionMinutes,
      breakOffsetMinutes: input.breakOffsetMinutes,
      wageAddition: input.wageAddition
    )
  }

  // swiftlint:disable:next function_parameter_count
  func createJobWithBaselineSnapshot(
    userId: String,
    name: String,
    color: String?,
    currency: String,
    payrollDay: Int?,
    halfTaxMonth: Int?,
    monthlyGoal: Int?,
    baselineSnapshot: JobBaselineSnapshotInput,
    payPeriod: PayPeriod? = nil
  ) async throws -> Job {
    let trimmedName = name.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmedName.isEmpty else {
      throw JobsRepositoryError.jobNameEmpty
    }

    let activeJobs = getActiveJobs(for: userId)
    let nextSortOrder = (activeJobs.map(\.sort_order).max() ?? -1) + 1
    let shouldBeDefault = activeJobs.isEmpty
    let resolvedCurrency = usesTariffRates(baselineSnapshot) ? "kr" : currency

    let createdJob = try await localStore.storeActor.createJob(
      userId: userId,
      name: trimmedName,
      color: color,
      currency: resolvedCurrency,
      isDefault: shouldBeDefault,
      sortOrder: nextSortOrder,
      payrollDay: payrollDay ?? 15,
      halfTaxMonth: halfTaxMonth,
      payPeriod: payPeriod,
      monthlyGoal: monthlyGoal
    )

    do {
      try await createBaselineSnapshot(baselineSnapshot, userId: userId, jobId: createdJob.id)

      triggerSync(userId: userId)
      logger.info("Created local job with baseline snapshot: \(createdJob.id)")
      return createdJob
    } catch {
      if let rollbackUserId = try? await localStore.storeActor.markJobPendingDelete(
        id: createdJob.id)
      {
        triggerSync(userId: rollbackUserId)
      }
      logger.error(
        "Failed to create baseline snapshot for job \(createdJob.id), rolled back job: \(error.localizedDescription)"
      )
      throw error
    }
  }

  func updateJob(
    userId: String,
    jobId: String,
    name: String,
    color: String?
  ) async throws -> Job? {
    let trimmedName = name.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmedName.isEmpty else {
      throw JobsRepositoryError.jobNameEmpty
    }

    do {
      let updated = try await localStore.storeActor.updateJobMetadata(
        id: jobId,
        name: trimmedName,
        color: color
      )
      logger.info("Updated job metadata for job: \(jobId)")
      triggerSync(userId: userId)
      return updated
    } catch LocalStoreWriteError.notFound {
      logger.warning("Job not found for metadata update: \(jobId)")
      return nil
    } catch {
      throw error
    }
  }

  func updateJobCurrency(
    userId: String,
    jobId: String,
    currency: String
  ) async throws -> Job? {
    if jobUsesTariffRates(userId: userId, jobId: jobId) {
      if let existingJob = getJob(id: jobId), existingJob.currency == currency {
        return existingJob
      }
      throw JobsRepositoryError.cannotChangeTariffJobCurrency
    }

    do {
      let updated = try await localStore.storeActor.updateJobCurrency(
        id: jobId,
        currency: currency
      )
      logger.info("Updated job currency for job: \(jobId)")
      triggerSync(userId: userId)
      return updated
    } catch LocalStoreWriteError.notFound {
      logger.warning("Job not found for currency update: \(jobId)")
      return nil
    } catch {
      throw error
    }
  }

  private func updateJobCurrencyDuringPaySetup(
    userId: String,
    jobId: String,
    currency: String
  ) async throws -> Job? {
    do {
      let updated = try await localStore.storeActor.updateJobCurrency(
        id: jobId,
        currency: currency
      )
      logger.info("Updated job currency during pay setup for job: \(jobId)")
      triggerSync(userId: userId)
      return updated
    } catch LocalStoreWriteError.notFound {
      logger.warning("Job not found for pay setup currency update: \(jobId)")
      return nil
    } catch {
      throw error
    }
  }

  // swiftlint:disable:next function_parameter_count
  func updateJobPaySettings(
    userId: String,
    jobId: String,
    payrollDay: Int?,
    halfTaxMonth: Int?,
    monthlyGoal: Int?,
    payPeriod: PayPeriod?
  ) async throws -> Job? {
    do {
      let updated = try await localStore.storeActor.updateJobPaySettings(
        id: jobId,
        payrollDay: payrollDay,
        halfTaxMonth: halfTaxMonth,
        monthlyGoal: monthlyGoal,
        payPeriod: payPeriod
      )
      logger.info("Updated pay settings for job: \(jobId)")
      triggerSync(userId: userId)
      return updated
    } catch LocalStoreWriteError.notFound {
      logger.warning("Job not found for pay settings update: \(jobId)")
      return nil
    } catch {
      throw error
    }
  }

  /// Saves the pay period and its history together. Check `PayPeriodTimeline.exceedsHistoryLimit`
  /// first, or this throws `LocalStoreWriteError.historyLimit`.
  func changeJobPayPeriod(
    userId: String, jobId: String, to period: PayPeriod, afterWindowEnding lastWindowEnd: String?
  ) async throws -> Job {
    let updated = try await localStore.storeActor.changeJobPayPeriod(
      id: jobId, to: period, afterWindowEnding: lastWindowEnd)
    logger.info("Changed pay period for job: \(jobId)")
    triggerSync(userId: userId)
    return updated
  }

  /// Throws `LocalStoreWriteError.historyLimit` when the edit leaves too many payday changes.
  func updateJobPayday(
    userId: String, jobId: String, fallbackPayrollDay: Int, edit: @escaping PaydayEdit
  ) async throws -> Job {
    let updated = try await localStore.storeActor.editJobPayday(
      id: jobId, fallbackPayrollDay: fallbackPayrollDay, edit: edit)
    logger.info("Updated payday for job: \(jobId)")
    triggerSync(userId: userId)
    return updated
  }

  private func existingLiveJob(id jobId: String, userId: String) throws -> Job {
    guard let existingJob = getJob(id: jobId), existingJob.user_id == userId else {
      throw JobsRepositoryError.jobNotFound
    }
    guard existingJob.deleted_at == nil else {
      throw JobsRepositoryError.jobDeleted
    }
    return existingJob
  }

  private func applyPaySetupCurrency(
    _ currency: String, replacing currentCurrency: String, userId: String, jobId: String,
    requiresTariffCurrency: Bool
  ) async throws {
    guard currentCurrency != currency else { return }
    if requiresTariffCurrency {
      _ = try await updateJobCurrencyDuringPaySetup(
        userId: userId,
        jobId: jobId,
        currency: currency
      )
    } else {
      _ = try await updateJobCurrency(
        userId: userId,
        jobId: jobId,
        currency: currency
      )
    }
  }

  // swiftlint:disable:next function_parameter_count function_body_length
  func completePaySetup(
    userId: String,
    jobId: String,
    currency: String,
    payrollDay: Int,
    halfTaxMonth: Int?,
    monthlyGoal: Int?,
    baselineSnapshot: JobBaselineSnapshotInput
  ) async throws -> Job {
    let existingJob = try existingLiveJob(id: jobId, userId: userId)

    let existingBaseline = snapshotsRepository.getBaselineSnapshot(for: userId, jobId: jobId)
    let requiresTariffCurrency =
      usesTariffRates(baselineSnapshot)
      || existingBaseline.map(usesTariffRates) == true
    let resolvedCurrency = requiresTariffCurrency ? "kr" : currency

    try await applyPaySetupCurrency(
      resolvedCurrency, replacing: existingJob.currency, userId: userId, jobId: jobId,
      requiresTariffCurrency: requiresTariffCurrency)

    _ = try await updateJobPaySettings(
      userId: userId,
      jobId: jobId,
      payrollDay: payrollDay,
      halfTaxMonth: halfTaxMonth,
      monthlyGoal: monthlyGoal,
      payPeriod: existingJob.pay_period
    )

    if existingBaseline != nil {
      return getJob(id: jobId) ?? existingJob
    }

    _ = try await snapshotsRepository.createSnapshot(
      userId: userId,
      jobId: jobId,
      fromDate: nil,
      hourlyWage: baselineSnapshot.hourlyWage,
      wageLevel: baselineSnapshot.wageLevel,
      tariffTypeId: baselineSnapshot.tariffTypeId,
      supplements: baselineSnapshot.supplements,
      overtime: baselineSnapshot.overtime,
      taxEnabled: baselineSnapshot.taxEnabled,
      taxPercentage: baselineSnapshot.taxPercentage,
      breakEnabled: baselineSnapshot.breakEnabled,
      breakMethod: baselineSnapshot.breakMethod,
      breakThresholdHours: baselineSnapshot.breakThresholdHours,
      breakDeductionMinutes: baselineSnapshot.breakDeductionMinutes,
      breakOffsetMinutes: baselineSnapshot.breakOffsetMinutes,
      wageAddition: baselineSnapshot.wageAddition
    )

    triggerSync(userId: userId)
    logger.info("Completed pay setup for job: \(jobId)")
    return getJob(id: jobId) ?? existingJob
  }

}

// MARK: - Archiving, deleting and ordering jobs

extension JobsRepository {
  func setDefaultJob(userId: String, jobId: String) async throws {
    guard let target = getActiveJobs(for: userId).first(where: { $0.id == jobId }) else {
      throw JobsRepositoryError.cannotSetArchivedOrDeletedDefault
    }

    if target.archived_at != nil || target.deleted_at != nil {
      throw JobsRepositoryError.cannotSetArchivedOrDeletedDefault
    }

    try await localStore.storeActor.setJobDefault(userId: userId, jobId: jobId)
    logger.info("Set default job: \(jobId)")
    triggerSync(userId: userId)
  }

  func archiveJob(userId: String, jobId: String) async throws {
    let activeJobs = getActiveJobs(for: userId)
    guard let target = activeJobs.first(where: { $0.id == jobId }) else {
      throw JobsRepositoryError.jobNotFound
    }
    if activeJobs.count <= 1 {
      throw JobsRepositoryError.cannotArchiveLastActiveJob
    }
    if target.is_default {
      throw JobsRepositoryError.cannotArchiveDefaultJob
    }

    let affectedUserId = try await localStore.storeActor.archiveJob(id: jobId)
    logger.info("Archived job: \(jobId)")
    triggerSync(userId: affectedUserId)
  }

  func restoreJob(userId: String, jobId: String) async throws {
    let jobs = getAllJobs(for: userId, includeArchived: true, includeDeleted: false)
    guard let target = jobs.first(where: { $0.id == jobId }) else {
      throw JobsRepositoryError.jobNotFound
    }
    guard target.archived_at != nil else {
      return
    }

    let activeJobs = getActiveJobs(for: userId)
    let nextSortOrder = (activeJobs.map(\.sort_order).max() ?? -1) + 1
    let affectedUserId = try await localStore.storeActor.restoreJob(
      id: jobId, sortOrder: nextSortOrder)
    logger.info("Restored job: \(jobId)")
    triggerSync(userId: affectedUserId)
  }

  func prepareJobDeletion(userId: String, jobId: String) async throws -> JobDeletionPreview {
    try await syncBeforeJobDeletion(userId: userId, jobId: jobId)
    return try await requestJobDeletion(jobId: jobId, userId: userId, confirmationToken: nil)
  }

  func deleteJob(userId: String, preview: JobDeletionPreview) async throws {
    guard preview.userId == userId, preview.deletedAtEpoch == nil else {
      throw JobsRepositoryError.jobNotFound
    }
    try await syncBeforeJobDeletion(userId: userId, jobId: preview.jobId)
    let receipt = try await requestJobDeletion(
      jobId: preview.jobId, userId: userId, confirmationToken: preview.confirmationToken
    )

    do {
      try await localStore.storeActor.applyConfirmedJobDeletion(userId: userId, receipt: receipt)
    } catch {
      // The server transaction has committed. A later pull also applies its tombstones.
      triggerSync(userId: userId)
      throw JobsRepositoryError.deletionRefreshFailed
    }

    NotificationCenter.default.post(name: .workSetupDataDidChange, object: nil)
    NativeWidgetStorage.updateWidgetStorage(for: userId)
    _ = await syncCoordinator.sync(reason: .manualRefresh, userId: userId)
    logger.info("Deleted archived job and history: \(preview.jobId)")
  }

  private func syncBeforeJobDeletion(userId: String, jobId: String) async throws {
    let result = await syncCoordinator.sync(reason: .manualRefresh, userId: userId)
    guard result.outcome == .completed else {
      throw JobsRepositoryError.deletionSyncRequired
    }
    try await localStore.storeActor.validateArchivedJobDeletion(userId: userId, jobId: jobId)
  }

  private func requestJobDeletion(
    jobId: String, userId: String, confirmationToken: String?
  ) async throws -> JobDeletionPreview {
    struct Args: Encodable, Sendable {
      let jobId: String
      let confirmationToken: String?
      enum CodingKeys: String, CodingKey {
        case jobId = "job_id"
        case confirmationToken = "confirmation_token"
      }
    }
    do {
      let response: JobDeletionPreview = try await ConvexAPI.app.mutation(
        "jobs:deleteArchived", Args(jobId: jobId, confirmationToken: confirmationToken))
      guard response.jobId == jobId, response.userId == userId else {
        throw JobsRepositoryError.jobNotFound
      }
      return response
    } catch let error as ConvexAPI.Failure {
      switch error.code {
      case "history_changed": throw JobsRepositoryError.deletionChanged
      case "not_archived": throw JobsRepositoryError.cannotDeleteUnarchivedJob
      case "not_found": throw JobsRepositoryError.jobNotFound
      default: throw error
      }
    }
  }

  func reorderJobs(userId: String, orderedJobIds: [String]) async throws {
    try await localStore.storeActor.reorderJobs(userId: userId, orderedJobIds: orderedJobIds)
    logger.info("Reordered jobs for user \(userId.prefix(8))")
    triggerSync(userId: userId)
  }

  func discardIncompleteJob(userId: String, jobId: String) async throws {
    guard snapshotsRepository.getSnapshots(for: userId, jobId: jobId).isEmpty else {
      return
    }
    let dependencyCounts = try deletionDependencyCounts(userId: userId, jobId: jobId)
    guard !JobDeletionPolicy.shouldBlockDeletion(dependencyCounts: dependencyCounts) else {
      return
    }

    let affectedUserId = try await localStore.storeActor.markJobPendingDelete(id: jobId)
    logger.info("Discarded incomplete job: \(jobId)")
    triggerSync(userId: affectedUserId)
  }
}
