import Foundation

// MARK: - Convex calls for the sync coordinator

/// One page of `sync:pull`. `cursor` is the revision of the last row, and `done` is true when the
/// page held fewer rows than asked for.
internal struct SyncPullPage<Row: Decodable & Sendable>: Decodable, Sendable {
  internal let rows: [Row]
  internal let cursor: Int64
  internal let done: Bool
}

/// What an update or remove answered.
internal enum SyncWriteOutcome<Row> {
  /// The write went through. The row is the server row after it.
  case ok(Row)
  /// The row is not at the expected revision, or it is deleted. The row is nil when the server
  /// has no row with this id for this user.
  case conflict(Row?)
}

/// What an insert answered.
internal enum SyncInsertOutcome<Row> {
  /// The row was created. The row is the server row.
  case ok(Row)
  /// A row with this id was already there, usually because an earlier insert committed after
  /// its request timed out. The row is what the server holds.
  case exists(Row)
}

extension SyncInsertOutcome: Sendable where Row: Sendable {}

/// The calls that create shifts on the server. Tests pass their own.
internal struct UserShiftInserts: Sendable {
  internal typealias Outcome = SyncInsertOutcome<SyncShiftRow>

  internal var one: @Sendable (_ owner: String, _ row: [String: AnyJSON]) async throws -> Outcome
  /// Creates every row or none, and answers with one outcome per row, in order.
  internal var many:
    @Sendable (_ owner: String, _ rows: [[String: AnyJSON]]) async throws -> [Outcome]

  internal static let server = Self(
    one: { owner, row in try await SyncConvex.insert(.userShifts, owner: owner, row: row) },
    many: { owner, rows in try await SyncConvex.insertUserShifts(owner: owner, rows: rows) }
  )
}

extension SyncTable {
  /// The Convex module that holds this table's write functions.
  fileprivate var convexModule: String {
    switch self {
    case .jobs: "jobs"
    case .userShifts: "userShifts"
    case .events: "events"
    case .recurringShifts: "recurringShifts"
    case .wageSnapshots: "wageSnapshots"
    case .payrollAdjustments: "payrollAdjustments"
    case .userSettings: "userSettings"
    case .notificationPreferences: "notificationPreferences"
    }
  }

  /// Whether the server has rows newer than `cursor`, given the reply of `sync:revisions`.
  /// A table missing from the reply counts as changed, so it still gets pulled.
  func hasChanges(in revisions: [String: Double], after cursor: Int64) -> Bool {
    guard let newest = revisions[tableName] else { return true }
    return newest > Double(cursor)
  }
}

/// The sync contract of `backend/convex/sync.ts` and `backend/convex/lib/syncWrite.ts`.
internal enum SyncConvex {
  // Swift doesn't allow a type inside a generic function, so this lives here.
  private struct NotificationPreferencesArgs: Encodable, Sendable {
    let expectedUserId: String
    let shiftRemindersEnabled: Bool
    let shiftReminderMinutesArray: [Int]
    let sharedShiftsEnabled: Bool

    enum CodingKeys: String, CodingKey {
      case expectedUserId = "expected_user_id"
      case shiftRemindersEnabled = "shift_reminders_enabled"
      case shiftReminderMinutesArray = "shift_reminder_minutes_array"
      case sharedShiftsEnabled = "shared_shifts_enabled"
    }
  }

  private struct PullArgs: Encodable, Sendable {
    let table: String
    let after: Int64
    let limit: Int
    let payrollRevision = PayrollRevision.current

    enum CodingKeys: String, CodingKey {
      case table, after, limit
      case payrollRevision = "payroll_revision"
    }
  }

  private struct InsertArgs: Encodable, Sendable {
    let expectedUserId: String
    let row: [String: AnyJSON]
    let payrollRevision: String?

    enum CodingKeys: String, CodingKey {
      case row
      case payrollRevision = "payroll_revision"
      case expectedUserId = "expected_user_id"
    }
  }

  private struct InsertManyArgs: Encodable, Sendable {
    let expectedUserId: String
    let rows: [[String: AnyJSON]]
    let payrollRevision = PayrollRevision.current

    enum CodingKeys: String, CodingKey {
      case rows
      case payrollRevision = "payroll_revision"
      case expectedUserId = "expected_user_id"
    }
  }

  /// `id` is nil for `user_settings`, which is keyed by the user.
  private struct UpdateArgs: Encodable, Sendable {
    let id: String?
    let expectedRevision: Int64
    let expectedUserId: String
    let set: [String: AnyJSON]
    let clear: [String]?
    let payrollRevision: String?

    enum CodingKeys: String, CodingKey {
      case id, set, clear
      case payrollRevision = "payroll_revision"
      case expectedRevision = "expected_revision"
      case expectedUserId = "expected_user_id"
    }
  }

  private struct RemoveArgs: Encodable, Sendable {
    let id: String
    let expectedRevision: Int64
    let expectedUserId: String
    let payrollRevision: String?

    enum CodingKeys: String, CodingKey {
      case id
      case payrollRevision = "payroll_revision"
      case expectedRevision = "expected_revision"
      case expectedUserId = "expected_user_id"
    }
  }

  private struct WriteReply<Row: Decodable>: Decodable {
    let status: String
    let row: Row?
  }

  /// The server sets these columns, so a write must not send them.
  private static let serverColumns: Set<String> = [
    "user_id", "created_at", "updated_at", "revision", "deleted_at",
  ]

  private static func isSent(_ column: String) -> Bool {
    !serverColumns.contains(column)
  }

  static func pull<Row: Decodable & Sendable>(
    _ table: SyncTable, after: Int64, limit: Int
  ) async throws -> SyncPullPage<Row> {
    try await ConvexAPI.app.query(
      "sync:pull", PullArgs(table: table.rawValue, after: after, limit: limit))
  }

  /// The newest revision of each synced table for the signed-in user, keyed by table name.
  static func revisions() async throws -> [String: Double] {
    try await ConvexAPI.app.query("sync:revisions")
  }

  /// Every row of a table for the signed-in user, deleted rows included. Pages until the server
  /// says it is done, so a table with more than one page of rows is read in full.
  static func pullAll<Row: Decodable & Sendable>(_ table: SyncTable, pageSize: Int = 500)
    async throws -> [Row]
  {
    var rows: [Row] = []
    var cursor: Int64 = 0
    while true {
      let page: SyncPullPage<Row> = try await pull(table, after: cursor, limit: pageSize)
      rows += page.rows
      // A page that does not move the cursor would repeat for ever.
      if page.done || page.cursor <= cursor { return rows }
      cursor = page.cursor
    }
  }

  /// Convex rejects `null` for an optional field, so a nil value leaves its key out.
  /// `owner` is the user id of the local row, here and in `update`, `remove` and `currentRow`.
  /// The server refuses the write with `wrong_user` when someone else is signed in, so a row
  /// queued by one account never lands in another's, and the other account's reply never
  /// decides what happens to it.
  static func insert<Row: Decodable>(
    _ table: SyncTable, owner: String, row: [String: AnyJSON]
  ) async throws -> SyncInsertOutcome<Row> {
    let reply: WriteReply<Row> = try await ConvexAPI.app.mutation(
      "\(table.convexModule):insert",
      InsertArgs(
        expectedUserId: owner.lowercased(), row: insertColumns(row),
        payrollRevision: payrollRevision(for: table))
    )
    return try insertOutcome(reply)
  }

  /// `insert` for several shifts in one transaction. One refused row saves none of them.
  static func insertUserShifts(
    owner: String, rows: [[String: AnyJSON]]
  ) async throws -> [SyncInsertOutcome<SyncShiftRow>] {
    let replies: [WriteReply<SyncShiftRow>] = try await ConvexAPI.app.mutation(
      "userShifts:insertMany",
      InsertManyArgs(expectedUserId: owner.lowercased(), rows: rows.map(insertColumns)))
    return try replies.map { try insertOutcome($0) }
  }

  private static func insertColumns(_ row: [String: AnyJSON]) -> [String: AnyJSON] {
    row.filter { isSent($0.key) && $0.value != .null }
  }

  private static func insertOutcome<Row: Decodable>(_ reply: WriteReply<Row>) throws
    -> SyncInsertOutcome<Row>
  {
    switch (reply.status, reply.row) {
    case ("ok", .some(let saved)): return .ok(saved)
    case ("exists", .some(let existing)): return .exists(existing)
    default: throw unexpected(reply.status)
    }
  }

  /// A column set to `null` goes in `clear`, because Convex has no `null` for optional fields.
  static func update<Row: Decodable>(
    _ table: SyncTable, owner: String, id: String?, expectedRevision: Int64,
    data: [String: AnyJSON]
  ) async throws -> SyncWriteOutcome<Row> {
    let columns = data.filter { isSent($0.key) }
    let cleared = columns.filter { $0.value == .null }.map { $0.key }.sorted()
    let args = UpdateArgs(
      id: id,
      expectedRevision: expectedRevision,
      expectedUserId: owner.lowercased(),
      set: columns.filter { $0.value != .null },
      clear: cleared.isEmpty ? nil : cleared,
      payrollRevision: payrollRevision(for: table))
    let reply: WriteReply<Row> = try await ConvexAPI.app.mutation(
      "\(table.convexModule):update", args)
    return try outcome(reply)
  }

  /// Soft deletes the row.
  static func remove<Row: Decodable>(
    _ table: SyncTable, owner: String, id: String, expectedRevision: Int64
  ) async throws -> SyncWriteOutcome<Row> {
    let reply: WriteReply<Row> = try await ConvexAPI.app.mutation(
      "\(table.convexModule):remove",
      RemoveArgs(
        id: id, expectedRevision: expectedRevision, expectedUserId: owner.lowercased(),
        payrollRevision: payrollRevision(for: table)))
    return try outcome(reply)
  }

  /// Sends the whole row. The last write wins, as with the old upsert on `user_id`. `owner` is
  /// the user the preferences were saved for, checked like an insert's.
  static func upsertNotificationPreferences<Row: Decodable>(
    owner: String,
    shiftRemindersEnabled: Bool, shiftReminderMinutesArray: [Int], sharedShiftsEnabled: Bool
  ) async throws -> Row {
    try await ConvexAPI.app.mutation(
      "notificationPreferences:upsert",
      NotificationPreferencesArgs(
        expectedUserId: owner.lowercased(),
        shiftRemindersEnabled: shiftRemindersEnabled,
        shiftReminderMinutesArray: shiftReminderMinutesArray,
        sharedShiftsEnabled: sharedShiftsEnabled))
  }

  /// The server row for `id`, deleted or not, or nil when the user has none. The backend has
  /// no query for one row, so this sends an empty update with a revision no row has. That
  /// always ends as a conflict, which carries the row, and it changes nothing.
  static func currentRow<Row: Decodable>(
    _ table: SyncTable, owner: String, id: String?
  ) async throws -> Row? {
    let outcome: SyncWriteOutcome<Row> = try await update(
      table, owner: owner, id: id, expectedRevision: -1, data: [:])
    if case .conflict(let row) = outcome { return row }
    return nil
  }

  private static func outcome<Row: Decodable>(_ reply: WriteReply<Row>) throws
    -> SyncWriteOutcome<Row>
  {
    switch (reply.status, reply.row) {
    case ("ok", .some(let saved)): return .ok(saved)
    case ("conflict", let current): return .conflict(current)
    default: throw unexpected(reply.status)
    }
  }

  private static func payrollRevision(for table: SyncTable) -> String? {
    switch table {
    case .userSettings, .notificationPreferences: nil
    default: PayrollRevision.current
    }
  }

  private static func unexpected(_ status: String) -> ConvexAPI.Failure {
    .server(code: nil, message: "Unexpected sync reply \"\(status)\"")
  }
}

/// Downloaded rows are immutable. Merging and saving still happen in table order.
enum SyncDownloadedPage: Sendable {
  case jobs(SyncPullPage<SyncJobRow>)
  case userShifts(SyncPullPage<SyncShiftRow>)
  case events(SyncPullPage<SyncEventRow>)
  case recurringShifts(SyncPullPage<SyncRecurringShiftRow>)
  case wageSnapshots(SyncPullPage<SyncWageSnapshotRow>)
  case payrollAdjustments(SyncPullPage<SyncPayrollAdjustmentRow>)
  case userSettings(SyncPullPage<SyncUserSettingsRow>)
  case notificationPreferences(SyncPullPage<SyncNotificationPreferencesRow>)

  static func fetch(_ table: SyncTable, after: Int64, limit: Int) async throws -> Self {
    switch table {
    case .jobs: return .jobs(try await SyncConvex.pull(table, after: after, limit: limit))
    case .userShifts:
      return .userShifts(try await SyncConvex.pull(table, after: after, limit: limit))
    case .events: return .events(try await SyncConvex.pull(table, after: after, limit: limit))
    case .recurringShifts:
      return .recurringShifts(try await SyncConvex.pull(table, after: after, limit: limit))
    case .wageSnapshots:
      return .wageSnapshots(try await SyncConvex.pull(table, after: after, limit: limit))
    case .payrollAdjustments:
      return .payrollAdjustments(try await SyncConvex.pull(table, after: after, limit: limit))
    case .userSettings:
      return .userSettings(try await SyncConvex.pull(table, after: after, limit: limit))
    case .notificationPreferences:
      return .notificationPreferences(try await SyncConvex.pull(table, after: after, limit: limit))
    }
  }

  /// Downloads at most two pages. Apply a completed leading page immediately, even if
  /// the next download is slow, so a timeout cannot starve already-downloaded tables.
  static func consumePair(
    _ requests: [(table: SyncTable, cursor: Int64)], limit: Int,
    fetch: @escaping @Sendable (SyncTable, Int64, Int) async throws -> Self = Self.fetch,
    consume: @escaping @Sendable (SyncTable, Int64, Result<Self, Error>) async -> Bool
  ) async -> Bool {
    precondition(requests.count <= 2)
    return await withTaskGroup(of: (Int, Result<Self, Error>).self) { group in
      for (index, request) in requests.enumerated() {
        group.addTask {
          do {
            try Task.checkCancellation()
            return (index, .success(try await fetch(request.table, request.cursor, limit)))
          } catch {
            return (index, .failure(error))
          }
        }
      }
      var replies: [Int: Result<Self, Error>] = [:]
      var next = 0
      for await (index, result) in group {
        replies[index] = result
        while let ready = replies.removeValue(forKey: next) {
          let request = requests[next]
          guard await consume(request.table, request.cursor, ready) else {
            group.cancelAll()
            return false
          }
          next += 1
        }
      }
      return true
    }
  }
}
