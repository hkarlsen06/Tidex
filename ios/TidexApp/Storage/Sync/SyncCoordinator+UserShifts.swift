import Foundation
import os.log

extension SyncCoordinator {

  // MARK: - User Shifts Push

  /// How many new shifts one request creates. Each insert also queues notifications, and the
  /// whole request is one transaction with Convex's limits.
  static let newShiftBatchSize = 50

  func pushUserShifts(userId: String) async throws -> TablePushResult {
    let storeActor = await MainActor.run { LocalStore.shared.storeActor }
    return try await pushUserShifts(userId: userId, storeActor: storeActor, inserts: .server)
  }

  func pushUserShifts(
    userId: String, storeActor: LocalStoreActor, inserts: UserShiftInserts
  ) async throws -> TablePushResult {
    let dirtyShifts = try await storeActor.dirtyUserShiftCopies(userId: userId)

    if dirtyShifts.isEmpty {
      return TablePushResult(table: .userShifts, rowsPushed: 0, newConflicts: 0, rebased: 0)
    }

    var tally = PushTally()
    var newShifts = dirtyShifts.filter { Self.isUnsentNewShift($0) }
    var otherShifts = dirtyShifts.filter { !Self.isUnsentNewShift($0) }
    if newShifts.count == 1 {
      otherShifts = dirtyShifts
      newShifts = []
    }

    for start in stride(from: 0, to: newShifts.count, by: Self.newShiftBatchSize) {
      let end = min(start + Self.newShiftBatchSize, newShifts.count)
      try await pushNewUserShifts(
        Array(newShifts[start..<end]), userId: userId, storeActor: storeActor, inserts: inserts,
        tally: &tally)
      // A sync that is cancelled later keeps this batch.
      try await storeActor.save()
    }

    for shift in otherShifts {
      try await pushIsolated(
        shift.id, table: .userShifts, tally: &tally,
        markConflict: { await storeActor.markShiftConflict(id: shift.id, serverSnapshot: nil) },
        push: {
          try await pushUserShift(
            shift, userId: userId, storeActor: storeActor, isRetry: false, inserts: inserts)
        })
    }

    try await storeActor.save()
    return tally.result(for: .userShifts)
  }

  /// A shift made on this device that no server reply has settled, so it can go in a batch.
  private static func isUnsentNewShift(_ shift: LocalUserShift) -> Bool {
    shift.serverRevision == 0 && shift.syncStatus == .dirty && !shift.dirtyFieldKeys.isEmpty
  }

  /// Creates a batch of new shifts in one request. When the server refuses the batch, it saved
  /// none of it, so each shift is sent on its own and only the bad ones are marked.
  private func pushNewUserShifts(
    _ shifts: [LocalUserShift],
    userId: String,
    storeActor: LocalStoreActor,
    inserts: UserShiftInserts,
    tally: inout PushTally
  ) async throws {
    // Captured before the request, so an edit made while it runs stays dirty.
    let baselines = shifts.map { SyncPushBaseline($0) }
    let outcomes: [UserShiftInserts.Outcome]
    do {
      let rows = try shifts.map { try insertData(for: $0, userId: userId) }
      outcomes = try await inserts.many(userId, rows)
      guard outcomes.count == shifts.count else {
        throw ConvexAPI.Failure.server(
          code: nil, message: "\(outcomes.count) replies for \(shifts.count) shifts")
      }
    } catch let error where Self.canPushOneByOne(after: error) {
      syncCoordinatorLogger.warning(
        "Sending \(shifts.count) new shifts one by one: \(error.localizedDescription)")
      for shift in shifts {
        try await pushIsolated(
          shift.id, table: .userShifts, tally: &tally,
          markConflict: { await storeActor.markShiftConflict(id: shift.id, serverSnapshot: nil) },
          push: {
            try await insertUserShift(
              shift, userId: userId, storeActor: storeActor, inserts: inserts)
          })
      }
      return
    }

    // The created rows first, because merging an existing row can send more requests, and one
    // of those can stop the sync.
    for (index, outcome) in outcomes.enumerated() {
      guard case .ok(let serverRow) = outcome else { continue }
      await settlePushedShift(
        shifts[index].id, serverRow: serverRow, baseline: baselines[index], storeActor: storeActor)
      tally.count(.success)
    }
    for (index, outcome) in outcomes.enumerated() {
      guard case .exists(let serverRow) = outcome else { continue }
      let shift = shifts[index]
      try await pushIsolated(
        shift.id, table: .userShifts, tally: &tally,
        markConflict: { await storeActor.markShiftConflict(id: shift.id, serverSnapshot: nil) },
        push: {
          try await mergeExistingShift(
            shift, serverRow: serverRow, userId: userId, storeActor: storeActor)
        })
    }
  }

  /// Whether a failed batch may be sent again one shift at a time. Network, gateway, sign-in,
  /// wrong user and cancellation errors would hit every shift, so they stop the push instead.
  /// Limits and bad arguments arrive as a server error without a code.
  static func canPushOneByOne(after error: Error) -> Bool {
    if isRowRejection(error) || error is DecodingError { return true }
    guard let failure = error as? ConvexAPI.Failure else { return false }
    switch failure {
    case .server(let code, _): return code == nil
    case .badResponse: return !failure.isGatewayFailure
    case .notSignedIn: return false
    }
  }

  func pushUserShift(
    _ shift: LocalUserShift,
    userId: String,
    storeActor: LocalStoreActor,
    isRetry: Bool,
    inserts: UserShiftInserts = .server
  ) async throws -> PushResult {
    let shiftId = shift.id

    if shift.syncStatus == .pendingDelete {
      return try await pushUserShiftDelete(shift, userId: userId, storeActor: storeActor)
    }

    let dirtyFields = shift.dirtyFieldKeys
    if dirtyFields.isEmpty {
      await storeActor.markShiftClean(id: shiftId)
      return .noChange
    }

    // Check if this is a new record that needs INSERT (serverRevision == 0 means never synced)
    if shift.serverRevision == 0 {
      return try await insertUserShift(
        shift, userId: userId, storeActor: storeActor, inserts: inserts)
    }

    let baseline = SyncPushBaseline(shift)
    let updateData = try userShiftUpdatePayload(for: shift, dirtyFields: dirtyFields)
    try requireNonEmptyUpdate(updateData, table: .userShifts, id: shiftId)

    let outcome: SyncWriteOutcome<SyncShiftRow> = try await SyncConvex.update(
      .userShifts, owner: shift.userId, id: shiftId,
      expectedRevision: shift.serverRevision, data: updateData)

    switch outcome {
    case .ok(let returnedRow):
      await settlePushedShift(
        shiftId, serverRow: returnedRow, baseline: baseline, storeActor: storeActor)

      return .success
    case .conflict(let serverRow):
      return try await handleShiftPushConflict(
        shift: shift,
        serverRow: serverRow,
        userId: userId,
        storeActor: storeActor,
        isRetry: isRetry
      )
    }
  }

  private func pushUserShiftDelete(
    _ shift: LocalUserShift,
    userId: String,
    storeActor: LocalStoreActor,
    retryRevision: Int64? = nil
  ) async throws -> PushResult {
    let shiftId = shift.id

    let outcome: SyncWriteOutcome<SyncShiftRow> = try await SyncConvex.remove(
      .userShifts, owner: shift.userId, id: shiftId,
      expectedRevision: retryRevision ?? shift.serverRevision)

    let serverRow: SyncShiftRow?
    switch outcome {
    case .ok(let returnedRow):
      let serverUpdatedAt = parseUpdatedAt(returnedRow.updated_at, table: .userShifts, id: shiftId)
      let serverDeletedAt = returnedRow.deleted_at.flatMap { parseISO8601($0) }

      await storeActor.markShiftDeleted(
        id: shiftId,
        serverUpdatedAt: serverUpdatedAt,
        serverRevision: returnedRow.revision,
        serverDeletedAt: serverDeletedAt
      )

      syncCoordinatorLogger.debug("Deleted shift \(shiftId.prefix(8))")

      return .deleted
    case .conflict(let current):
      serverRow = current
    }

    if let serverRow {
      let serverUpdatedAt = parseUpdatedAt(serverRow.updated_at, table: .userShifts, id: shiftId)
      let serverDeletedAt = serverRow.deleted_at.flatMap { parseISO8601($0) }

      if serverDeletedAt != nil {
        await storeActor.markShiftDeleted(
          id: shiftId,
          serverUpdatedAt: serverUpdatedAt,
          serverRevision: serverRow.revision,
          serverDeletedAt: serverDeletedAt
        )
        return .deleted
      }

      // Another write moved the revision after this device last saw the row. The user deleted
      // the row, so the delete wins, as the local fields do when an update is rebased. Retry
      // once against the current revision.
      if retryRevision == nil {
        return try await pushUserShiftDelete(
          shift, userId: userId, storeActor: storeActor, retryRevision: serverRow.revision)
      }

      let serverSnapshot = UserShiftServerSnapshot.from(
        row: serverRow, updatedAt: serverUpdatedAt, deletedAt: serverDeletedAt)
      await storeActor.markShiftConflict(id: shiftId, serverSnapshot: serverSnapshot)
    }
    // The server has no row at all, for example after it purged old soft deleted rows. The row
    // is gone there, which is what the delete wanted. Retire the local row instead of retrying
    // on every sync.
    if serverRow == nil {
      let deletedAt = Date()
      await storeActor.markShiftDeleted(
        id: shiftId,
        serverUpdatedAt: deletedAt,
        serverRevision: shift.serverRevision,
        serverDeletedAt: deletedAt
      )
      return .deleted
    }
    return .conflict
  }

  /// Insert a new user shift that was created locally (serverRevision == 0)
  private func insertUserShift(
    _ shift: LocalUserShift,
    userId: String,
    storeActor: LocalStoreActor,
    inserts: UserShiftInserts = .server
  ) async throws -> PushResult {
    let baseline = SyncPushBaseline(shift)
    let outcome = try await inserts.one(
      shift.userId, try insertData(for: shift, userId: userId))

    switch outcome {
    case .ok(let returnedRow):
      await settlePushedShift(
        shift.id, serverRow: returnedRow, baseline: baseline, storeActor: storeActor)
      return .success
    case .exists(let serverRow):
      return try await mergeExistingShift(
        shift, serverRow: serverRow, userId: userId, storeActor: storeActor)
    }
  }

  /// Columns of a partial shift UPDATE, limited to the fields marked dirty.
  private func userShiftUpdatePayload(
    for shift: LocalUserShift, dirtyFields: Set<UserShiftField>
  ) throws -> [String: AnyJSON] {
    var update = PartialUpdatePayload(dirtyFields: dirtyFields)
    update.set(.jobId, "job_id", shift.jobId.jsonOrNull { .string($0) })
    update.set(.shiftDate, "shift_date", .string(shift.shiftDateString))
    update.set(.startTime, "start_time", .string(shift.startTime))
    update.set(.endTime, "end_time", .string(shift.endTime))
    try update.set(
      .customPauseWindows, "custom_pause_windows",
      try shift.customPauseWindows.jsonOrNull {
        try requireAnyJSON(
          $0, table: .userShifts, id: shift.id, field: "custom_pause_windows")
      })
    try update.set(
      .customSupplements, "custom_supplements",
      try shift.customSupplements.jsonOrNull {
        try requireAnyJSON($0, table: .userShifts, id: shift.id, field: "custom_supplements")
      })
    update.set(.note, "note", shift.note.jsonOrNull { .string($0) })
    return update.data
  }

  /// Every column of a shift the server doesn't have.
  private func insertData(
    for shift: LocalUserShift, userId: String
  ) throws -> [String: AnyJSON] {
    var insert = try userShiftUpdatePayload(
      for: shift, dirtyFields: Set(UserShiftField.allCases))
    insert["id"] = .string(shift.id)
    insert["user_id"] = .string(userId)
    return insert
  }

  /// Marks a shift the server just saved as clean.
  private func settlePushedShift(
    _ shiftId: String,
    serverRow returnedRow: SyncShiftRow,
    baseline: SyncPushBaseline,
    storeActor: LocalStoreActor
  ) async {
    let serverUpdatedAt = parseUpdatedAt(returnedRow.updated_at, table: .userShifts, id: shiftId)
    let serverSnapshot = UserShiftServerSnapshot.from(
      row: returnedRow, updatedAt: serverUpdatedAt, deletedAt: nil)

    await storeActor.markShiftPushed(
      id: shiftId,
      serverRow: returnedRow,
      serverUpdatedAt: serverUpdatedAt,
      serverRevision: returnedRow.revision,
      snapshot: serverSnapshot,
      baseline: baseline
    )

    syncCoordinatorLogger.debug("Pushed shift \(shiftId.prefix(8))")
  }

  /// The row exists, usually because an earlier insert committed after the request timed out
  /// locally. Merges onto it.
  private func mergeExistingShift(
    _ shift: LocalUserShift, serverRow: SyncShiftRow, userId: String, storeActor: LocalStoreActor
  ) async throws -> PushResult {
    syncCoordinatorLogger.warning("Shift \(shift.id.prefix(8)) already exists on server, merging")
    return try await handleShiftPushConflict(
      shift: shift, serverRow: serverRow, userId: userId, storeActor: storeActor, isRetry: false)
  }

  private func handleShiftPushConflict(
    shift: LocalUserShift,
    serverRow: SyncShiftRow?,
    userId: String,
    storeActor: LocalStoreActor,
    isRetry: Bool
  ) async throws -> PushResult {
    let shiftId = shift.id

    guard let serverRow else {
      syncCoordinatorLogger.debug("Shift \(shiftId.prefix(8)) was deleted on server")
      await storeActor.markShiftConflict(id: shiftId, serverSnapshot: nil)
      return .conflict
    }

    let serverUpdatedAt = parseUpdatedAt(serverRow.updated_at, table: .userShifts, id: shiftId)
    let serverDeletedAt = serverRow.deleted_at.flatMap { parseISO8601($0) }

    let newServerSnapshot = UserShiftServerSnapshot.from(
      row: serverRow, updatedAt: serverUpdatedAt, deletedAt: serverDeletedAt)

    if serverDeletedAt != nil {
      await storeActor.markShiftConflict(id: shiftId, serverSnapshot: newServerSnapshot)
      return .conflict
    }

    guard !isRetry else {
      // The server moved again during the retry
      await storeActor.markShiftConflict(id: shiftId, serverSnapshot: newServerSnapshot)
      return .conflict
    }

    // Rebase onto the server row and retry once. Local values that still differ stay, and the
    // unacknowledged local values remain pending.
    await storeActor.autoMergeShift(
      id: shiftId,
      serverRow: serverRow,
      serverUpdatedAt: serverUpdatedAt,
      serverRevision: serverRow.revision,
      serverDeletedAt: serverDeletedAt,
      newSnapshot: newServerSnapshot
    )

    if let rebasedShift = try await storeActor.userShiftCopy(id: shiftId) {
      let retryResult = try await pushUserShift(
        rebasedShift, userId: userId, storeActor: storeActor, isRetry: true)
      if retryResult == .success {
        return .rebased
      }
      return retryResult
    }
    return .conflict
  }
}
