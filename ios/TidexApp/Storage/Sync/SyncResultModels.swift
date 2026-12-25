import Foundation

// MARK: - Sync Result Types

internal struct TablePullResult {
  internal let table: SyncTable
  internal let rowsProcessed: Int
  /// Not used since the pull moved to revision cursors. Always nil.
  internal let lastUpdatedAt: Date?
  /// Not used since the pull moved to revision cursors. Always nil.
  internal let lastUpdatedAtTieId: String?
  /// The table's revision cursor after the pull
  internal let maxRevision: Int64
  internal let newConflicts: Int, autoMerged: Int
  internal let affectedMonths: Set<ShiftChangeAffectedMonth>
}

/// How a sync request ended.
internal enum SyncOutcome: Equatable {
  /// The sync ran to the end, or there was nothing to sync.
  case completed
  /// Another sync was running and this request did not wait for it.
  case alreadyRunning
  /// A recent successful sync made this one unnecessary.
  case skippedRecentSync
  /// The caller's task was cancelled, or the account changed while the request waited.
  case cancelled
  /// The sync ran past its time limit and was stopped.
  case timedOut
  /// The sync stopped on an error. `message` is for logs.
  case failed(message: String)
}

internal struct SyncResult {
  internal let outcome: SyncOutcome
  internal var tableResults: [TablePullResult] = []
  internal var pushResults: [TablePushResult] = []
  internal var totalRowsProcessed = 0
  internal var totalRowsPushed = 0
  internal var totalConflicts = 0
  internal var totalAutoMerged = 0
  internal var duration: TimeInterval = 0
}

// MARK: - Push Result Types

internal struct TablePushResult {
  internal let table: SyncTable
  internal let rowsPushed: Int, newConflicts: Int, rebased: Int
  internal let affectedMonths: Set<ShiftChangeAffectedMonth> = []
  /// Rows skipped because of an error that is not a server rejection. They stay dirty.
  internal var failedRows: Int = 0
}

/// Counts what became of the rows a push sent.
internal struct PushTally {
  private var rowsPushed = 0
  private var newConflicts = 0
  private var rebased = 0
  internal var failedRows = 0

  internal mutating func count(_ result: PushResult) {
    switch result {
    case .success, .deleted:
      rowsPushed += 1

    case .conflict:
      newConflicts += 1

    case .rebased:
      rebased += 1
      rowsPushed += 1

    case .noChange:
      break
    }
  }

  internal func result(for table: SyncTable) -> TablePushResult {
    TablePushResult(
      table: table, rowsPushed: rowsPushed, newConflicts: newConflicts, rebased: rebased,
      failedRows: failedRows)
  }
}

// MARK: - Sync Completion Summary

internal struct SyncTableChange: Equatable {
  internal let table: SyncTable
  internal let pulledRows: Int, pushedRows: Int, newConflicts: Int, autoMerged: Int, rebased: Int
  internal let affectedMonths: Set<ShiftChangeAffectedMonth>

  internal var changesLocalReadModels: Bool {
    pulledRows > 0 || newConflicts > 0 || autoMerged > 0 || rebased > 0
  }
}

internal struct SyncCompletionSummary: Equatable {
  internal let reason: SyncReason
  internal let userId: String
  internal let completedAt: Date
  internal let tableChanges: [SyncTableChange]

  internal init(
    reason: SyncReason,
    userId: String,
    tableResults: [TablePullResult],
    pushResults: [TablePushResult],
    completedAt: Date = Date()
  ) {
    self.reason = reason
    self.userId = userId
    self.completedAt = completedAt

    let pullResultsByTable: [SyncTable: TablePullResult] =
      Dictionary(uniqueKeysWithValues: tableResults.map { ($0.table, $0) })
    let pushResultsByTable: [SyncTable: TablePushResult] =
      Dictionary(uniqueKeysWithValues: pushResults.map { ($0.table, $0) })
    let tables: Set<SyncTable> = Set(pullResultsByTable.keys).union(pushResultsByTable.keys)

    self.tableChanges = tables.sorted { $0.rawValue < $1.rawValue }.map { table in
      let pullResult: TablePullResult? = pullResultsByTable[table]
      let pushResult: TablePushResult? = pushResultsByTable[table]
      return SyncTableChange(
        table: table,
        pulledRows: pullResult?.rowsProcessed ?? 0,
        pushedRows: pushResult?.rowsPushed ?? 0,
        newConflicts: (pullResult?.newConflicts ?? 0) + (pushResult?.newConflicts ?? 0),
        autoMerged: pullResult?.autoMerged ?? 0,
        rebased: pushResult?.rebased ?? 0,
        affectedMonths: (pullResult?.affectedMonths ?? []).union(pushResult?.affectedMonths ?? [])
      )
    }
  }

  internal var localReadModelChanges: [SyncTableChange] {
    tableChanges.filter(\.changesLocalReadModels)
  }

  internal var hasLocalReadModelChanges: Bool {
    !localReadModelChanges.isEmpty
  }
}

internal enum PushResult {
  case conflict
  case deleted
  case noChange
  case rebased
  case success
}

// MARK: - Conflict Resolution

internal enum ConflictResolution {
  /// Keep the local (iPhone) version and push to server
  case keepLocal
  /// Keep the server (Web) version and discard local changes
  case keepServer
}
