import SwiftData
import XCTest

@testable import Tidex

/// A wage entry's agreement and overtime must survive offline edits, a relaunch, both sync
/// directions and edits to other entries. These tests use the real store, the pay editor's
/// planner and the sync coordinator's row handling. Only the network is replaced: server rows are
/// decoded from JSON, and push payloads are read where the coordinator would send them.
@MainActor
internal final class WageSnapshotSyncIntegrityTests: XCTestCase {
  private let userId: String = "user-1"
  private let jobId: String = "job-1"
  private let sync: SyncCoordinator = .init()

  /// Sets every overtime key the server sends, none of them to its default.
  private static let customOvertime = OvertimeConfig(
    enabled: true,
    weeklyThresholdHours: 37.5,
    dailyThresholdHours: 9, dailyThresholdFrom: "2027-01-01",
    rules: [
      OvertimeRule(
        days: [1, 2, 3, 4, 5, 6, 7], appliesOnHolidays: true, from: "00:00", to: "24:00",
        percent: 50, excludedDates: ["2026-12-24"]),
      OvertimeRule(
        days: [4], appliesOnHolidays: false, from: "00:00", to: "24:00", percent: 100,
        dates: ["2026-12-24"]),
    ],
    retainSupplements: true,
    premiumBaseMultiplier: 1.25,
    baseRate: 210.25,
    retainedSupplements: [
      SupplementRule(
        days: [6, 7], from: "00:00", to: "24:00", percent: 50, stackingGroup: "weekend")
    ], followsAgreement: false
  )

  private static let editedOvertime = OvertimeConfig(
    enabled: true,
    weeklyThresholdHours: 35,
    rules: [
      OvertimeRule(
        days: [1, 2, 3, 4, 5, 6, 7], appliesOnHolidays: true, from: "00:00", to: "24:00",
        percent: 40, dates: ["2027-01-01"])
    ],
    baseRate: 199.5
  )

  private static let serverOvertime = OvertimeConfig(
    enabled: true,
    weeklyThresholdHours: 42.5,
    rules: [
      OvertimeRule(
        days: [1, 2, 3, 4, 5, 6, 7], appliesOnHolidays: true, from: "00:00", to: "24:00",
        percent: 75)
    ]
  )

  // MARK: - Offline edits and relaunch

  internal func testOfflineEditsKeepAgreementAndOvertimeDirty() async throws {
    let store = try makeStoreActor()

    let ids = try await editOffline(in: store)

    try await assertOfflineEdits(ids, in: store)
  }

  internal func testOfflineEditsSurviveARelaunch() async throws {
    let url = try temporaryStoreURL()
    let ids = try await editOffline(at: url)

    let reopened = LocalStore(configuration: ModelConfiguration(url: url))

    XCTAssertFalse(reopened.isStorageUnavailable)
    try await assertOfflineEdits(ids, in: reopened.storeActor)
  }

  private struct OfflineEntries {
    /// Created on this device and never sent.
    let created: String
    /// Pulled from the server, then edited on this device.
    let synced: String
  }

  private func editOffline(at url: URL) async throws -> OfflineEntries {
    let store = LocalStore(configuration: ModelConfiguration(url: url))
    XCTAssertFalse(store.isStorageUnavailable)
    return try await editOffline(in: store.storeActor)
  }

  private func editOffline(in store: LocalStoreActor) async throws -> OfflineEntries {
    let created = try await createOfflineEntry(in: store)
    try await correct(created.id, in: store) {
      $0.tariffTypeId = "nho_hotel"
      $0.overtime = Self.editedOvertime
    }

    try await pull(serverRow(id: "synced", revision: 1, overtime: Self.customOvertime), into: store)
    try await correct("synced", in: store) {
      $0.tariffTypeId = "nho_hotel"
      $0.overtime = Self.editedOvertime
    }
    return OfflineEntries(created: created.id, synced: "synced")
  }

  private func assertOfflineEdits(_ ids: OfflineEntries, in store: LocalStoreActor) async throws {
    let created = try await storedEntry(ids.created, in: store)
    XCTAssertEqual(created.syncStatus, .dirty)
    XCTAssertEqual(created.serverRevision, 0, "A row never sent must still be inserted")
    XCTAssertEqual(created.dirtyFieldKeys, Set(WageSnapshotField.allCases))
    XCTAssertEqual(created.tariffTypeId, "nho_hotel")
    XCTAssertEqual(created.toWageSnapshot().overtime, Self.editedOvertime)

    let synced = try await storedEntry(ids.synced, in: store)
    XCTAssertEqual(synced.syncStatus, .dirty)
    XCTAssertEqual(synced.serverRevision, 1)
    XCTAssertEqual(synced.dirtyFieldKeys, [.tariffTypeId, .overtime])
    XCTAssertEqual(synced.tariffTypeId, "nho_hotel")
    XCTAssertEqual(synced.toWageSnapshot().overtime, Self.editedOvertime)
    // A later pull merges against the server values last seen, so those must stay too.
    let lastSynced = try XCTUnwrap(
      WageSnapshotServerSnapshot.decode(from: synced.lastSyncedSnapshot))
    XCTAssertEqual(lastSynced.tariffTypeId, "hk_retail")
    XCTAssertEqual(
      try kSyncJSONDecoder.decode(OvertimeConfig.self, from: lastSynced.overtime),
      Self.customOvertime)
  }

  // MARK: - Push

  internal func testPushSendsAgreementOvertimeAndEveryOtherColumn() async throws {
    let store = try makeStoreActor()
    let created = try await createOfflineEntry(in: store)
    let offline = try await storedEntry(created.id, in: store)

    let insert = try sync.wageSnapshotInsertPayload(for: offline, userId: userId)

    XCTAssertEqual(
      Set(insert.keys), Set(WageSnapshotField.allCases.map(\.rawValue)).union(["id", "user_id"]))
    XCTAssertEqual(insert["tariff_type_id"], .string("hk_retail"))
    XCTAssertEqual(insert["wage_level"], .integer(4))
    XCTAssertEqual(insert["overtime"], try AnyJSON(Self.customOvertime))
    XCTAssertEqual(insert["break_offset_minutes"], .integer(180))

    try await acknowledgePush(of: offline, payload: insert, revision: 1, in: store)
    let pushed = try await storedEntry(created.id, in: store)
    XCTAssertEqual(pushed.syncStatus, .clean)
    XCTAssertEqual(pushed.tariffTypeId, "hk_retail")
    XCTAssertEqual(pushed.toWageSnapshot().overtime, Self.customOvertime)

    try await correct(created.id, in: store) {
      $0.tariffTypeId = "nho_hotel"
      $0.overtime = Self.editedOvertime
    }
    let edited = try await storedEntry(created.id, in: store)

    let update = try sync.wageSnapshotUpdatePayload(for: edited, dirtyFields: edited.dirtyFieldKeys)

    // The server drops the addition from a write that changes the agreement without it.
    XCTAssertEqual(
      update,
      [
        "tariff_type_id": .string("nho_hotel"), "overtime": try AnyJSON(Self.editedOvertime),
        "wage_addition": .double(18.5),
      ])
  }

  // MARK: - Pull

  internal func testPullOntoACleanEntryTakesTheServersAgreementAndOvertime() async throws {
    let store = try makeStoreActor()
    let first = try await pull(
      serverRow(id: "entry", revision: 1, overtime: Self.customOvertime), into: store)
    XCTAssertEqual(first, .inserted)

    let second = try await pull(
      serverRow(id: "entry", revision: 2, tariffTypeId: "nho_hotel", overtime: Self.serverOvertime),
      into: store)

    XCTAssertEqual(second, .updated)
    let stored = try await storedEntry("entry", in: store)
    XCTAssertEqual(stored.syncStatus, .clean)
    XCTAssertEqual(stored.serverRevision, 2)
    XCTAssertEqual(stored.tariffTypeId, "nho_hotel")
    XCTAssertEqual(stored.toWageSnapshot().overtime, Self.serverOvertime)
    let lastSynced = try XCTUnwrap(
      WageSnapshotServerSnapshot.decode(from: stored.lastSyncedSnapshot))
    XCTAssertEqual(lastSynced.overtime, stored.overtime)
  }

  /// The pull stores a row it did not find through `upsertWageSnapshot`. When the row exists by
  /// then, the stored row must end up equal to the server's in every property.
  internal func testStoringAPulledRowOverAnExistingEntryReplacesEveryValue() async throws {
    let store = try makeStoreActor()
    try await pull(serverRow(id: "entry", revision: 1, overtime: Self.customOvertime), into: store)
    let row = try serverRow(
      id: "entry", revision: 2, hourlyWage: 250.25, tariffTypeId: "nho_hotel",
      overtime: Self.serverOvertime)
    let localUpdatedAt = Date()
    // The store takes the row it is sent, so the expected values come from an identical copy.
    let expected = storedValues(try Self.localEntry(from: row, localUpdatedAt: localUpdatedAt))

    try await store.upsertWageSnapshot(
      try Self.localEntry(from: row, localUpdatedAt: localUpdatedAt))
    try await store.save()

    let stored = try await storedEntry("entry", in: store)
    XCTAssertEqual(storedValues(stored), expected)
  }

  internal func testPullOntoAnEditedEntryKeepsTheLocalEditsFieldByField() async throws {
    let store = try makeStoreActor()
    try await pull(serverRow(id: "entry", revision: 1, overtime: Self.customOvertime), into: store)
    try await correct("entry", in: store) {
      $0.overtime = Self.editedOvertime
      $0.taxPercentage = 40
    }

    // Another device changed the agreement, the wage and the overtime, but not the tax.
    let result = try await pull(
      serverRow(
        id: "entry", revision: 2, hourlyWage: 250.25, tariffTypeId: "nho_hotel",
        overtime: Self.serverOvertime),
      into: store)

    XCTAssertEqual(result, .autoMerged)
    let merged = try await storedEntry("entry", in: store)
    XCTAssertEqual(merged.toWageSnapshot().overtime, Self.editedOvertime)
    XCTAssertEqual(merged.taxPercentage, 40)
    XCTAssertEqual(merged.tariffTypeId, "nho_hotel")
    XCTAssertEqual(merged.hourlyWage, 250.25)
    XCTAssertEqual(merged.serverRevision, 2)
    XCTAssertEqual(merged.syncStatus, .dirty)
    XCTAssertEqual(merged.dirtyFieldKeys, [.overtime, .taxPercentage])
    XCTAssertEqual(
      try sync.wageSnapshotUpdatePayload(for: merged, dirtyFields: merged.dirtyFieldKeys),
      ["overtime": try AnyJSON(Self.editedOvertime), "tax_percentage": .double(40)])
  }

  // MARK: - Round trip

  internal func testServerRowRoundTripsKeyForKey() async throws {
    let json = """
      {"id": "entry", "user_id": "user-1", "job_id": "job-1", "from_date": "2026-12-01",
       "hourly_wage": 245.5, "wage_level": 4, "tariff_type_id": "hk_retail",
       "supplements": {"rules": [
         {"days": [6], "from": "13:00", "to": "18:00", "rate": 22.5, "stackingGroup": "weekend"},
         {"days": [2, 3, 4, 5], "from": "21:00", "to": "24:00", "percent": 25, "origin": "local"}]},
       "overtime": {"enabled": true, "weeklyThresholdHours": 37.5, "dailyThresholdHours": 9,
         "dailyThresholdFrom": "2027-01-01", "followsAgreement": false, "retainSupplements": true,
         "premiumBaseMultiplier": 1.25, "baseRate": 210.25,
         "retainedSupplements": [
           {"days": [6, 7], "from": "00:00", "to": "24:00", "percent": 50, "stackingGroup": "weekend"}],
         "rules": [
           {"days": [2, 3, 4, 5, 6, 7], "appliesOnHolidays": true, "from": "00:00", "to": "24:00",
            "percent": 50, "excludedDates": ["2026-12-24"]},
           {"days": [4], "appliesOnHolidays": false, "from": "00:00", "to": "24:00",
            "percent": 100, "dates": ["2026-12-24"]}]},
       "tax_enabled": true, "tax_percentage": 32.5, "break_enabled": true,
       "break_method": "fixed_offset", "break_threshold_hours": 5.5,
       "break_deduction_minutes": 30, "break_offset_minutes": 180, "wage_addition": 18.5,
       "created_at": "2026-11-01T08:00:00.000Z", "updated_at": "2026-12-01T10:00:00.000Z",
       "revision": 3}
      """
    let data = Data(json.utf8)
    let row = try JSONDecoder().decode(SyncWageSnapshotRow.self, from: data)
    var sent = try JSONDecoder().decode([String: AnyJSON].self, from: data)
    for column in ["created_at", "updated_at", "revision"] {
      sent.removeValue(forKey: column)
    }
    let store = try makeStoreActor()

    try await pull(row, into: store)
    let stored = try await storedEntry("entry", in: store)
    let insert = try sync.wageSnapshotInsertPayload(for: stored, userId: userId)
    let update = try sync.wageSnapshotUpdatePayload(
      for: stored, dirtyFields: Set(WageSnapshotField.allCases))

    XCTAssertEqual(insert, sent)
    XCTAssertEqual(update, sent.filter { $0.key != "id" && $0.key != "user_id" })
  }

  // MARK: - Other entries

  internal func testCorrectingOneDatedEntryLeavesTheOtherEntriesUntouched() async throws {
    let store = try makeStoreActor()
    try await pull(
      serverRow(id: "baseline", revision: 1, hourlyWage: 230.5, overtime: Self.customOvertime),
      into: store)
    try await pull(
      serverRow(
        id: "march", revision: 1, fromDate: "2026-03-01", hourlyWage: 240.5,
        overtime: Self.serverOvertime),
      into: store)
    try await pull(
      serverRow(
        id: "september", revision: 1, fromDate: "2026-09-01", hourlyWage: 250.5,
        overtime: Self.customOvertime),
      into: store)
    let before = try await storedEntries(in: store)

    let writes = try await correct("march", in: store) { $0.overtime = Self.editedOvertime }

    XCTAssertEqual(writes.count, 1)
    let after = try await storedEntries(in: store)
    XCTAssertEqual(after["baseline"], before["baseline"])
    XCTAssertEqual(after["september"], before["september"])
    let march = try await storedEntry("march", in: store)
    XCTAssertEqual(march.fromDateString, "2026-03-01")
    XCTAssertEqual(march.hourlyWage, 240.5)
    XCTAssertEqual(march.toWageSnapshot().overtime, Self.editedOvertime)
    XCTAssertEqual(march.dirtyFieldKeys, [.overtime])
  }
}

// MARK: - Helpers

extension WageSnapshotSyncIntegrityTests {
  private func makeStoreActor() throws -> LocalStoreActor {
    let schema = Schema([
      LocalJob.self, LocalUserShift.self, LocalEvent.self, LocalRecurringShift.self,
      LocalWageSnapshot.self, LocalPayrollAdjustment.self, LocalUserSettings.self,
      LocalNotificationPreferences.self, LocalSyncState.self, LocalSharedShift.self,
      LocalSharer.self, LocalShiftPreview.self, LocalSharedShiftFetchRecord.self,
    ])
    let configuration = ModelConfiguration(
      schema: schema, isStoredInMemoryOnly: true, allowsSave: true)
    let container = try ModelContainer(for: schema, configurations: [configuration])
    return LocalStoreActor(modelContainer: container)
  }

  private func temporaryStoreURL() throws -> URL {
    let directory = FileManager.default.temporaryDirectory
      .appendingPathComponent(UUID().uuidString, isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    addTeardownBlock { try FileManager.default.removeItem(at: directory) }
    return directory.appendingPathComponent("default.store")
  }

  /// The row as stored now. A copy doesn't follow later changes, so read again after each store call.
  private func storedEntry(_ id: String, in store: LocalStoreActor) async throws
    -> LocalWageSnapshot
  {
    let record = try await store.wageSnapshotCopy(id: id)
    return try XCTUnwrap(record)
  }

  private func storedEntries(in store: LocalStoreActor) async throws -> [String: [AnyHashable?]] {
    let copies = try await store.allWageSnapshotCopies(userId: userId)
    return Dictionary(uniqueKeysWithValues: copies.map { ($0.id, storedValues($0)) })
  }

  private func createOfflineEntry(in store: LocalStoreActor) async throws -> WageSnapshot {
    try await store.createWageSnapshot(
      userId: userId, jobId: jobId, fromDate: Date.fromISODateString("2026-12-01"),
      hourlyWage: 260.5, wageLevel: 4, tariffTypeId: "hk_retail",
      supplements: SupplementRulesSnapshot(
        rules: [SupplementRule(days: [1, 2, 3, 4, 5], from: "18:00", to: "24:00", rate: 22.5)]),
      overtime: Self.customOvertime, taxEnabled: true, taxPercentage: 32.5, breakEnabled: true,
      breakMethod: "fixed_offset", breakThresholdHours: 5.5, breakDeductionMinutes: 30,
      breakOffsetMinutes: 180, wageAddition: 18.5)
  }

  /// Saves a correction of one entry the way the pay editor does.
  @discardableResult
  private func correct(
    _ id: String, in store: LocalStoreActor, _ change: (inout WageSnapshotEditorInput) -> Void
  ) async throws -> [WageSnapshotWrite] {
    let entries = try await store.allWageSnapshotCopies(userId: userId).map {
      $0.toWageSnapshot()
    }
    let entry = try XCTUnwrap(entries.first { $0.id == id })
    var settings = WageSnapshotEditorInput(from: entry)
    change(&settings)
    let writes = try WageChangePlanner.writes(
      for: .correcting(snapshotId: id), settings: settings, in: entries)
    try await store.applyWageSnapshotWrites(writes, userId: userId, jobId: jobId)
    return writes
  }

  /// A row as `sync:pull` returns it.
  private func serverRow(
    id: String, revision: Int64, fromDate: String? = nil, hourlyWage: Double = 245.5,
    tariffTypeId: String = "hk_retail", overtime: OvertimeConfig
  ) throws -> SyncWageSnapshotRow {
    let overtimeJSON = try JSONSerialization.jsonObject(with: JSONEncoder().encode(overtime))
    var row: [String: Any] = [
      "id": id, "user_id": userId, "job_id": jobId, "hourly_wage": hourlyWage, "wage_level": 4,
      "tariff_type_id": tariffTypeId, "supplements": ["rules": [Any]()],
      "overtime": overtimeJSON,
      "tax_enabled": true, "tax_percentage": 32.5, "break_enabled": true,
      "break_method": "proportional", "break_threshold_hours": 5.5,
      "break_deduction_minutes": 30, "updated_at": ISO8601Timestamp.string(from: Date()),
      "revision": revision,
    ]
    if let fromDate {
      row["from_date"] = fromDate
    }
    let data = try JSONSerialization.data(withJSONObject: row)
    return try JSONDecoder().decode(SyncWageSnapshotRow.self, from: data)
  }

  /// Applies one pulled row the way a pull page does, then saves like the end of the page.
  @discardableResult
  private func pull(_ row: SyncWageSnapshotRow, into store: LocalStoreActor) async throws
    -> SyncCoordinator.ApplyResult
  {
    let result = try await sync.applyWageSnapshotRow(row, storeActor: store)
    try await store.save()
    return result
  }

  /// The row the pull builds for a server row it has not stored yet.
  nonisolated private static func localEntry(
    from row: SyncWageSnapshotRow, localUpdatedAt: Date
  ) throws -> LocalWageSnapshot {
    let updatedAt = try XCTUnwrap(ISO8601Timestamp.date(from: row.updated_at))
    let snapshot = WageSnapshotServerSnapshot.from(
      row: row.toWageSnapshot(), updatedAt: updatedAt, revision: row.revision, deletedAt: nil)
    return LocalWageSnapshot(
      id: row.id,
      userId: row.user_id,
      jobId: row.job_id,
      fromDate: row.from_date.flatMap {
        FormatterCache.isoDateFormatter(timeZone: Date.localTimeZone).date(from: $0)
      },
      hourlyWage: row.hourly_wage,
      wageLevel: row.wage_level,
      tariffTypeId: row.tariff_type_id,
      supplements: try kCanonicalJSONEncoder.encode(row.supplements),
      overtime: try kCanonicalJSONEncoder.encode(row.overtime ?? .disabled),
      taxEnabled: row.tax_enabled,
      taxPercentage: row.tax_percentage,
      breakEnabled: row.break_enabled,
      breakMethod: row.break_method,
      breakThresholdHours: row.break_threshold_hours,
      breakDeductionMinutes: row.break_deduction_minutes,
      breakOffsetMinutes: row.break_offset_minutes,
      serverUpdatedAt: updatedAt,
      serverRevision: row.revision,
      syncStatus: .clean,
      dirtyFields: LocalWageSnapshot.emptyDirtyFields(),
      lastSyncedSnapshot: try snapshot.encodedOrThrow(),
      localUpdatedAt: localUpdatedAt
    )
  }

  /// Stores the server's reply to a push as `pushWageSnapshot` does. The server saves what it
  /// was sent, so the reply is the payload plus the columns the server sets.
  private func acknowledgePush(
    of row: LocalWageSnapshot, payload: [String: AnyJSON], revision: Int64,
    in store: LocalStoreActor
  ) async throws {
    var reply = payload
    reply["user_id"] = .string(userId)
    reply["updated_at"] = .string(ISO8601Timestamp.string(from: Date()))
    reply["revision"] = .integer(Int(revision))
    let serverRow = try JSONDecoder().decode(
      SyncWageSnapshotRow.self, from: JSONEncoder().encode(reply))
    let updatedAt = try XCTUnwrap(ISO8601Timestamp.date(from: serverRow.updated_at))
    let baseline = SyncPushBaseline(row)
    await store.markWageSnapshotPushed(
      id: row.id,
      serverRow: serverRow,
      serverUpdatedAt: updatedAt,
      serverRevision: revision,
      snapshot: .from(
        row: serverRow.toWageSnapshot(), updatedAt: updatedAt, revision: revision, deletedAt: nil),
      baseline: baseline
    )
    try await store.save()
  }
}

/// Every stored property of a wage entry, so two rows compare byte for byte.
private func storedValues(_ row: LocalWageSnapshot) -> [AnyHashable?] {
  [
    row.id, row.userId, row.jobId, row.fromDate, row.hourlyWage, row.wageLevel, row.tariffTypeId,
    row.supplements, row.overtime, row.taxEnabled, row.taxPercentage, row.breakEnabled,
    row.breakMethod, row.breakThresholdHours, row.breakDeductionMinutes, row.breakOffsetMinutes,
    row.serverUpdatedAt, row.serverRevision, row.serverDeletedAt, row.syncStatusRaw,
    row.dirtyFields, row.lastSyncedSnapshot, row.localUpdatedAt, row.conflictServerSnapshot,
  ]
}

extension WageSnapshotSyncIntegrityTests {
  internal func testAWageChangeAlwaysSendsTheAddition() async throws {
    let store = try makeStoreActor()
    let created = try await createOfflineEntry(in: store)
    let offline = try await storedEntry(created.id, in: store)
    XCTAssertEqual(offline.wageAddition, 18.5)
    let insert = try sync.wageSnapshotInsertPayload(for: offline, userId: userId)
    try await acknowledgePush(of: offline, payload: insert, revision: 1, in: store)

    try await correct(created.id, in: store) { $0.hourlyWage += 10 }
    let raised = try await storedEntry(created.id, in: store)
    XCTAssertEqual(
      try sync.wageSnapshotUpdatePayload(for: raised, dirtyFields: raised.dirtyFieldKeys),
      ["hourly_wage": .double(270.5), "wage_addition": .double(18.5)])

    XCTAssertEqual(
      try sync.wageSnapshotUpdatePayload(for: raised, dirtyFields: [.taxEnabled]),
      ["tax_enabled": .bool(true)],
      "A change that leaves the wage alone does not send the addition")

    try await correct(created.id, in: store) { $0.wageAddition = nil }
    let cleared = try await storedEntry(created.id, in: store)
    XCTAssertNil(cleared.wageAddition)
    XCTAssertEqual(
      try sync.wageSnapshotUpdatePayload(for: cleared, dirtyFields: [.wageAddition]),
      ["wage_addition": .null])
  }
}
