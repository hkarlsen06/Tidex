import AppIntents
import CoreSpotlight
import CryptoKit
import Foundation
import os.log

private let logger = Logger(subsystem: "com.tidex.app", category: "AssistantSpotlight")

protocol AssistantSearchIndex: Sendable {
  func indexAppEntities(_ appEntities: [some IndexedEntity], priority: Int) async throws
  func deleteAppEntities<Entity: IndexedEntity>(ofType entityType: Entity.Type) async throws
  func deleteAllSearchableItems() async throws
}

// CSSearchableIndex is documented as safe to use from any thread.
extension CSSearchableIndex: @retroactive @unchecked Sendable, AssistantSearchIndex {}

/// Lets Spotlight cleanups run without holding up launch or sign-out. A cleanup deletes
/// everything, so a reindex that arrives meanwhile runs after it.
@MainActor
final class AssistantCleanupQueue {
  static let shared = AssistantCleanupQueue()

  private var runningCount = 0
  private var pendingReindex: (@MainActor () async -> Void)?

  func start(_ cleanup: @escaping @MainActor () async -> Void) -> Task<Void, Never> {
    runningCount += 1
    // It belongs to the account that is leaving.
    pendingReindex = nil
    return Task {
      await cleanup()
      runningCount -= 1
      guard runningCount == 0, let reindex = pendingReindex else { return }
      pendingReindex = nil
      await reindex()
    }
  }

  /// Keeps the latest `reindex` for when the cleanups end.
  /// - Returns: false when no cleanup is running, so the caller should go ahead itself.
  func postpone(_ reindex: @escaping @MainActor () async -> Void) -> Bool {
    guard runningCount > 0 else { return false }
    pendingReindex = reindex
    return true
  }
}

/// Keeps Spotlight's copy of the user's shifts and jobs in step with the local store.
@MainActor
enum AssistantSpotlight {
  private static let digestDefaultsKey = "AssistantSpotlight.indexedPayloadDigest.v1"

  /// Replaces the indexed shifts and jobs with `userId`'s. Deleted shifts drop out because
  /// every call starts from an empty index. Indexes nothing unless `userId` is signed in and
  /// acting for themself. Skips the CoreSpotlight XPC round-trip when the indexed payload
  /// matches the last persisted SHA256 digest. Returns at once while a cleanup is running, and
  /// indexes after it.
  static func reindex(
    userId: String,
    shifts: [ShiftWithComputations],
    jobs: [Job],
    now: Date = Date(),
    access: AssistantAccess? = nil,
    index: any AssistantSearchIndex = CSSearchableIndex.default(),
    digestStore: UserDefaults? = nil,
    cleanupQueue: AssistantCleanupQueue? = nil
  ) async {
    let queue = cleanupQueue ?? (index is CSSearchableIndex ? .shared : nil)
    if let queue,
      queue.postpone({
        await reindex(
          userId: userId, shifts: shifts, jobs: jobs, now: now, access: access, index: index,
          digestStore: digestStore)
      })
    {
      return
    }

    let store = digestStore ?? (index is CSSearchableIndex ? .standard : nil)
    let normalizedUserId = userId.lowercased()
    let currentAccess = access ?? .current

    do {
      guard currentAccess == .user(id: normalizedUserId) else {
        store?.removeObject(forKey: digestDefaultsKey)
        try await index.deleteAppEntities(ofType: ShiftEntity.self)
        try await index.deleteAppEntities(ofType: JobEntity.self)
        return
      }

      let window = AssistantShifts.window(around: now)
      let shiftEntities = AssistantShifts.entities(from: shifts, jobs: jobs).filter {
        $0.end >= window.startDate && $0.start <= window.endDate
      }
      let jobEntities = jobs.filter { $0.archived_at == nil }.map(JobEntity.init)

      let digest = payloadDigest(
        userId: normalizedUserId,
        shifts: shiftEntities,
        jobs: jobEntities
      )
      if let store, store.string(forKey: digestDefaultsKey) == digest {
        return
      }

      // A failure below leaves the index incomplete, so the old digest no longer describes it.
      store?.removeObject(forKey: digestDefaultsKey)
      try await index.deleteAppEntities(ofType: ShiftEntity.self)
      try await index.deleteAppEntities(ofType: JobEntity.self)

      // Read access after the deletes, so a sign-out or impersonation that started meanwhile wins.
      guard (access ?? .current) == .user(id: normalizedUserId) else { return }

      try await index.indexAppEntities(shiftEntities, priority: 0)
      try await index.indexAppEntities(jobEntities, priority: 0)
      TidexShortcuts.updateAppShortcutParameters()
      store?.set(digest, forKey: digestDefaultsKey)
    } catch {
      logger.error("Spotlight update failed: \(error.localizedDescription, privacy: .public)")
    }
  }

  /// Sign-out and account switches call this, so the next account never finds these items.
  /// Doesn't wait for the system, which can take many seconds to answer.
  @discardableResult
  static func startRemoveAll(
    index: any AssistantSearchIndex = CSSearchableIndex.default(),
    cleanupQueue: AssistantCleanupQueue = .shared
  ) -> Task<Void, Never> {
    cleanupQueue.start { await removeAll(index: index) }
  }

  static func removeAll(
    index: any AssistantSearchIndex = CSSearchableIndex.default(),
    digestStore: UserDefaults? = nil
  ) async {
    let store = digestStore ?? (index is CSSearchableIndex ? .standard : nil)
    store?.removeObject(forKey: digestDefaultsKey)

    do {
      try await index.deleteAllSearchableItems()
    } catch {
      logger.error("Spotlight cleanup failed: \(error.localizedDescription, privacy: .public)")
    }

    // Siri and Shortcuts also save performed actions independently of the search index.
    var intentTypes: [any AppIntent.Type] = [
      NextShiftIntent.self, EarningsIntent.self, HoursWorkedIntent.self, EarnedSoFarIntent.self,
      StopClockIntent.self, ExtendShiftIntent.self, AddShiftIntent.self, MoveShiftIntent.self,
      FriendScheduleIntent.self, OpenShiftIntent.self, OpenJobIntent.self,
    ]
    if #available(iOS 27, *) {
      intentTypes += [SendFriendMessageIntent.self, DraftFriendMessageIntent.self]
    }
    for intentType in intentTypes {
      do {
        try await IntentDonationManager.shared.deleteDonations(matching: .intentType(intentType))
      } catch {
        let name = String(describing: intentType)
        logger.error(
          "Shortcut cleanup failed for \(name, privacy: .public): \(error.localizedDescription, privacy: .public)"
        )
      }
    }
    TidexShortcuts.updateAppShortcutParameters()
  }

  private static func payloadDigest(
    userId: String,
    shifts: [ShiftEntity],
    jobs: [JobEntity]
  ) -> String {
    var hasher = SHA256()
    hasher.update(data: Data("u:\(userId)\n".utf8))
    for shift in shifts.sorted(by: { $0.id < $1.id }) {
      let startBits = shift.start.timeIntervalSince1970.bitPattern
      let endBits = shift.end.timeIntervalSince1970.bitPattern
      let line = "s:\(shift.id)|\(shift.jobName)|\(startBits)|\(endBits)|\(shift.isRecurring)\n"
      hasher.update(data: Data(line.utf8))
    }
    for job in jobs.sorted(by: { $0.id < $1.id }) {
      let line = "j:\(job.id)|\(job.name)\n"
      hasher.update(data: Data(line.utf8))
    }
    return hasher.finalize().map { String(format: "%02x", $0) }.joined()
  }
}
