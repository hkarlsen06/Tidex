import Foundation
import SwiftData
import XCTest

@testable import Tidex

@MainActor
final class LocalStoreShiftReadTests: XCTestCase {
  private let userId = "user-1"
  private let startDate = Date(timeIntervalSince1970: 1_700_000_000)
  private let endDate = Date(timeIntervalSince1970: 1_700_086_400)

  func testJobScopedReadPreservesAccountDeletionAndInclusiveDateFilters() async throws {
    let store = try makeStore(
      jobs: [makeJob(id: "default-job", isDefault: true)],
      shifts: [
        makeShift(id: "start", jobId: "selected-job", date: startDate, status: .dirty),
        makeShift(id: "end", jobId: "selected-job", date: endDate, status: .conflict),
        makeShift(id: "other-job", jobId: "default-job"),
        makeShift(id: "legacy", jobId: nil),
        makeShift(id: "other-user", jobId: "selected-job", ownerId: "user-2"),
        makeShift(id: "pending-delete", jobId: "selected-job", status: .pendingDelete),
        makeShift(id: "server-deleted", jobId: "selected-job", deletedAt: startDate),
        makeShift(id: "before", jobId: "selected-job", date: startDate.addingTimeInterval(-1)),
        makeShift(id: "after", jobId: "selected-job", date: endDate.addingTimeInterval(1)),
      ]
    )

    let shifts = await store.fetchShifts(
      userId: userId, startDate: startDate, endDate: endDate, jobId: "selected-job")

    XCTAssertEqual(shifts.map(\.id), ["end", "start"])
  }

  func testActiveDefaultJobIncludesLegacyShifts() async throws {
    let store = try makeStore(
      jobs: [makeJob(id: "default-job", isDefault: true)],
      shifts: [
        makeShift(id: "assigned", jobId: "default-job", date: endDate),
        makeShift(id: "legacy", jobId: nil),
        makeShift(id: "other-job", jobId: "other-job"),
      ]
    )

    let shifts = await store.fetchShifts(
      userId: userId, startDate: startDate, endDate: endDate, jobId: "default-job")

    XCTAssertEqual(shifts.map(\.id), ["assigned", "legacy"])
  }

  func testLegacyShiftsRequireAnActiveDefaultJobForTheSameAccount() async throws {
    let invalidDefaultJobs = [
      makeJob(id: "selected-job", isDefault: false),
      makeJob(id: "selected-job", isDefault: true, archivedAt: startDate),
      makeJob(id: "selected-job", isDefault: true, deletedAt: startDate),
      makeJob(id: "selected-job", isDefault: true, ownerId: "user-2"),
    ]

    for job in invalidDefaultJobs {
      let store = try makeStore(
        jobs: [job],
        shifts: [
          makeShift(id: "assigned", jobId: "selected-job"),
          makeShift(id: "legacy", jobId: nil),
        ]
      )

      let shifts = await store.fetchShifts(
        userId: userId, startDate: startDate, endDate: endDate, jobId: "selected-job")

      XCTAssertEqual(shifts.map(\.id), ["assigned"])
    }
  }

  func testUnscopedReadIncludesAllJobsAndLegacyRowsWithoutADefaultJob() async throws {
    let store = try makeStore(
      shifts: [
        makeShift(id: "first-job", jobId: "job-1", date: endDate),
        makeShift(id: "second-job", jobId: "job-2", date: startDate.addingTimeInterval(1)),
        makeShift(id: "legacy", jobId: nil),
        makeShift(id: "other-user", jobId: nil, ownerId: "user-2"),
        makeShift(id: "pending-delete", jobId: nil, status: .pendingDelete),
      ]
    )

    let shifts = await store.fetchShifts(
      userId: userId, startDate: startDate, endDate: endDate)

    XCTAssertEqual(shifts.map(\.id), ["first-job", "second-job", "legacy"])
  }

  func testScopedReadWithoutAMatchingJobReturnsNoRows() async throws {
    let store = try makeStore(shifts: [makeShift(id: "legacy", jobId: nil)])

    let shifts = await store.fetchShifts(
      userId: userId, startDate: startDate, endDate: endDate, jobId: "missing-job")

    XCTAssertTrue(shifts.isEmpty)
  }

  private func makeStore(jobs: [LocalJob] = [], shifts: [LocalUserShift]) throws -> LocalStoreActor
  {
    let schema = Schema([LocalJob.self, LocalUserShift.self])
    let configuration = ModelConfiguration(schema: schema, isStoredInMemoryOnly: true)
    let container = try ModelContainer(for: schema, configurations: [configuration])
    let context = ModelContext(container)
    for job in jobs {
      context.insert(job)
    }
    for shift in shifts {
      context.insert(shift)
    }
    try context.save()
    return LocalStoreActor(modelContainer: container)
  }

  private func makeJob(
    id: String,
    isDefault: Bool,
    archivedAt: Date? = nil,
    deletedAt: Date? = nil,
    ownerId: String? = nil
  ) -> LocalJob {
    LocalJob(
      id: id,
      userId: ownerId ?? userId,
      name: id,
      isDefault: isDefault,
      sortOrder: 0,
      archivedAt: archivedAt,
      deletedAt: deletedAt,
      serverUpdatedAt: startDate,
      serverRevision: 1,
      lastSyncedSnapshot: Data(),
      localUpdatedAt: startDate
    )
  }

  private func makeShift(
    id: String,
    jobId: String?,
    date: Date? = nil,
    ownerId: String? = nil,
    status: SyncStatus = .clean,
    deletedAt: Date? = nil
  ) -> LocalUserShift {
    LocalUserShift(
      id: id,
      userId: ownerId ?? userId,
      jobId: jobId,
      shiftDate: date ?? startDate,
      startTime: "09:00",
      endTime: "17:00",
      serverUpdatedAt: startDate,
      serverRevision: 1,
      serverDeletedAt: deletedAt,
      syncStatus: status,
      lastSyncedSnapshot: Data(),
      localUpdatedAt: startDate
    )
  }
}

// MARK: - Stored days across time zones

/// A day value is stored as the first instant of its day in the phone's time zone. These tests
/// move the phone between zones and check that every stored day still reads as the same date.
@MainActor
final class StoredDayTimeZoneTests: XCTestCase {
  private let userId = "user-1"
  private let edited = Date(timeIntervalSince1970: 1_790_000_000)

  // MARK: Reading before the stored days have moved

  func testADayReadsTheSameAfterEachTripOnEveryDayOfTheYear() throws {
    // Read as a plain instant, 24 December from Oslo is 23 December in London and New York.
    // A year of days covers both sides of every change to and from summer time.
    let trips = [
      ("Europe/Oslo", "Europe/London"), ("Europe/Oslo", "America/New_York"),
      ("Asia/Bangkok", "Europe/Oslo"), ("America/New_York", "Europe/Oslo"),
      // Past +12:00, and two zones whose midnights are the same instants a day apart.
      ("Pacific/Auckland", "America/New_York"), ("Pacific/Kiritimati", "Europe/Oslo"),
      ("Pacific/Apia", "Pacific/Pago_Pago"),
      ("Europe/Oslo", "Europe/Stockholm"),
    ]
    for (from, to) in trips {
      let home = try zone(from)
      let away = try zone(to)
      for day in try everyDayOf2026() {
        let value = try stored(day, in: home)
        XCTAssertEqual(
          StoredDay.string(for: value, anchor: home, zone: away), day, "\(from) to \(to)")
        XCTAssertEqual(
          StoredDay.moved(value, from: home, to: away), try stored(day, in: away),
          "\(from) to \(to) on \(day)")
      }
    }
  }

  func testADayWrittenAfterTheZoneChangedKeepsItsDate() throws {
    // Sync can write a row for the new zone before the stored days have moved.
    let oslo = try zone("Europe/Oslo")
    let london = try zone("Europe/London")
    let value = try stored("2026-12-24", in: london)

    XCTAssertEqual(StoredDay.string(for: value, anchor: oslo, zone: london), "2026-12-24")
    XCTAssertEqual(StoredDay.moved(value, from: oslo, to: london), value)
  }

  // MARK: Moving the stored days

  func testEveryKindOfStoredDayMovesWithThePhoneAndNothingBecomesUnsent() throws {
    let home = try zone("Europe/Oslo")
    let away = try zone("America/New_York")
    let container = try makeContainer()
    let context = ModelContext(container)
    let shift = makeShift(id: "shift", date: try stored("2026-12-24", in: home), status: .dirty)
    shift.dirtyFieldKeys = [.startTime]
    context.insert(shift)
    context.insert(
      LocalEvent(
        id: "event", userId: userId, startDate: try stored("2026-12-31", in: home),
        endDate: try stored("2027-01-02", in: home), isAllDay: true, startTime: nil,
        endTime: nil, note: "Cabin", serverUpdatedAt: edited, serverRevision: 3,
        lastSyncedSnapshot: Data(), localUpdatedAt: edited))
    context.insert(makeRate(id: "rate", from: try stored("2026-07-01", in: home)))
    context.insert(makeRate(id: "first-rate", from: nil))
    context.insert(
      makePayment(
        id: "payment", payout: try stored("2026-04-15", in: home),
        earnedFrom: try stored("2026-03-01", in: home),
        earnedTo: try stored("2026-03-31", in: home)))
    context.insert(makeFriendShift(id: "friend", date: try stored("2026-11-01", in: home)))
    try context.save()

    let changed = try StoredDayAnchoring.move(in: context, from: home, to: away)

    XCTAssertEqual(changed, 5, "The pay rate without a start date has no day to move")
    let reader = ModelContext(container)
    let movedShift = try XCTUnwrap(reader.fetch(FetchDescriptor<LocalUserShift>()).first)
    XCTAssertEqual(movedShift.shiftDate, try stored("2026-12-24", in: away))
    XCTAssertEqual(movedShift.syncStatus, .dirty)
    XCTAssertEqual(movedShift.dirtyFieldKeys, [.startTime])
    XCTAssertEqual(movedShift.localUpdatedAt, edited)
    XCTAssertEqual(movedShift.serverRevision, 4)
    let movedEvent = try XCTUnwrap(reader.fetch(FetchDescriptor<LocalEvent>()).first)
    XCTAssertEqual(movedEvent.startDate, try stored("2026-12-31", in: away))
    XCTAssertEqual(movedEvent.endDate, try stored("2027-01-02", in: away))
    XCTAssertEqual(movedEvent.syncStatus, .clean)
    let rates = try reader.fetch(FetchDescriptor<LocalWageSnapshot>())
    XCTAssertEqual(
      rates.first { $0.id == "rate" }?.fromDate, try stored("2026-07-01", in: away))
    XCTAssertNil(rates.first { $0.id == "first-rate" }?.fromDate)
    let payment = try XCTUnwrap(reader.fetch(FetchDescriptor<LocalPayrollAdjustment>()).first)
    XCTAssertEqual(payment.payoutDate, try stored("2026-04-15", in: away))
    XCTAssertEqual(payment.earnedFromDate, try stored("2026-03-01", in: away))
    XCTAssertEqual(payment.earnedToDate, try stored("2026-03-31", in: away))
    XCTAssertEqual(payment.syncStatus, .clean)
    let friendShift = try XCTUnwrap(reader.fetch(FetchDescriptor<LocalSharedShift>()).first)
    XCTAssertEqual(friendShift.shiftDate, try stored("2026-11-01", in: away))

    XCTAssertEqual(
      try StoredDayAnchoring.move(in: ModelContext(container), from: away, to: away), 0,
      "A phone that stays in its zone has nothing to move")
  }

  func testAMonthReadReturnsItsFirstAndLastDayAfterATrip() async throws {
    let home = try zone("Europe/Oslo")
    let away = try zone("America/New_York")
    let container = try makeContainer()
    let context = ModelContext(container)
    for day in ["2026-10-31", "2026-11-01", "2026-11-30", "2026-12-01"] {
      context.insert(makeShift(id: day, date: try stored(day, in: home)))
    }
    try context.save()

    _ = try StoredDayAnchoring.move(in: context, from: home, to: away)

    let firstDay = try stored("2026-11-01", in: away)
    let lastDay = try stored("2026-11-30", in: away)
    let november = await LocalStoreActor(modelContainer: container).fetchShifts(
      userId: userId, startDate: firstDay, endDate: lastDay)
    XCTAssertEqual(november.map(\.id), ["2026-11-30", "2026-11-01"])
  }

  func testAShiftCreatedBeforeATripIsPushedWithItsOwnDate() throws {
    // The phone was three hours further east when the shift was created and has not synced
    // since. Read as a plain instant here, its date is the day before.
    let here = Date.localTimeZone
    let day = "2026-12-24"
    let hereStart = try stored(day, in: here)
    let before = try XCTUnwrap(
      TimeZone(secondsFromGMT: here.secondsFromGMT(for: hereStart) + 3 * 3_600))
    let context = ModelContext(try makeContainer())
    let created = makeShift(
      id: "created", date: try stored(day, in: before), revision: 0, status: .dirty)
    created.dirtyFieldKeys = Set(UserShiftField.allCases)
    context.insert(created)
    try context.save()
    let anchorBefore = StoredDay.anchor
    defer { StoredDay.setAnchor(anchorBefore, defaults: nil) }
    StoredDay.setAnchor(before, defaults: nil)

    // A push builds its date from this string, also before the stored days have moved.
    XCTAssertEqual(created.shiftDateString, day)
    XCTAssertEqual(created.toShiftRow().shift_date, day)

    XCTAssertEqual(StoredDayAnchoring.settle(in: context, zone: here, defaults: nil), 1)

    XCTAssertEqual(StoredDay.anchor?.identifier, here.identifier)
    let moved = try XCTUnwrap(context.fetch(FetchDescriptor<LocalUserShift>()).first)
    XCTAssertEqual(moved.shiftDate, hereStart)
    XCTAssertEqual(moved.shiftDateString, day)
    XCTAssertEqual(moved.syncStatus, .dirty)
    XCTAssertEqual(moved.dirtyFieldKeys, Set(UserShiftField.allCases))
    XCTAssertEqual(moved.serverRevision, 0)
    XCTAssertEqual(moved.localUpdatedAt, edited)
    XCTAssertEqual(
      StoredDayAnchoring.settle(in: context, zone: here, defaults: nil), 0,
      "Settled once, a phone that stays put reads its days as before")
  }

  // MARK: A store from before the anchor existed

  func testAStoreWithoutAnAnchorKeepsTheDaysOfAPhoneThatStayedHome() throws {
    let oslo = try zone("Europe/Oslo")
    let container = try makeContainer()
    let context = ModelContext(container)
    context.insert(makeShift(id: "winter", date: try stored("2026-12-24", in: oslo)))
    context.insert(makeShift(id: "summer", date: try stored("2026-07-01", in: oslo)))
    // A date picker stored this payment with its time of day. It is not sent yet.
    let pickedAt = try stored("2026-04-15", in: oslo).addingTimeInterval(51_187)
    let payment = makePayment(id: "picked", payout: pickedAt, earnedFrom: nil, earnedTo: nil)
    payment.syncStatus = .dirty
    payment.dirtyFieldKeys = [.payoutDate]
    context.insert(payment)
    try context.save()

    _ = try StoredDayAnchoring.move(in: context, from: nil, to: oslo)

    let reader = ModelContext(container)
    let shifts = try reader.fetch(FetchDescriptor<LocalUserShift>())
    XCTAssertEqual(
      shifts.first { $0.id == "winter" }?.shiftDate, try stored("2026-12-24", in: oslo))
    XCTAssertEqual(
      shifts.first { $0.id == "summer" }?.shiftDate, try stored("2026-07-01", in: oslo))
    let picked = try XCTUnwrap(reader.fetch(FetchDescriptor<LocalPayrollAdjustment>()).first)
    XCTAssertEqual(plainDay(picked.payoutDate, in: oslo), "2026-04-15")
    XCTAssertEqual(picked.dirtyFieldKeys, [.payoutDate])
  }

  func testAStoreWithoutAnAnchorTakesASyncedDayFromItsSyncedCopy() throws {
    // Rows pulled on a trip to Kiritimati (+14:00), read at home in Oslo. Each one's last synced
    // copy holds the date as the server's text, so no guess is needed.
    let oslo = try zone("Europe/Oslo")
    let abroad = try zone("Pacific/Kiritimati")
    let container = try makeContainer()
    let context = ModelContext(container)
    context.insert(
      makeShift(
        id: "pulled", date: try stored("2026-12-24", in: abroad), syncedDay: "2026-12-24"))
    let event = LocalEvent(
      id: "event", userId: userId, startDate: try stored("2026-12-31", in: abroad),
      endDate: try stored("2027-01-02", in: abroad), isAllDay: true, startTime: nil,
      endTime: nil, note: "Cabin", serverUpdatedAt: edited, serverRevision: 3,
      lastSyncedSnapshot: EventServerSnapshot(
        startDate: "2026-12-31", endDate: "2027-01-02", isAllDay: true, startTime: nil,
        endTime: nil, note: "Cabin", notificationMinutesArray: nil,
        notificationAnchorTime: nil, updatedAt: edited, revision: 3, deletedAt: nil
      ).encoded(), localUpdatedAt: edited)
    context.insert(event)
    context.insert(
      makeRate(id: "rate", from: try stored("2026-07-01", in: abroad), syncedDay: "2026-07-01"))
    context.insert(
      makePayment(
        id: "payment", payout: try stored("2026-04-15", in: abroad),
        earnedFrom: try stored("2026-03-01", in: abroad),
        earnedTo: try stored("2026-03-31", in: abroad),
        syncedPayout: "2026-04-15", syncedEarned: ("2026-03-01", "2026-03-31")))
    // The date of this one was changed on the trip and is not sent. Its synced copy holds the
    // old date, so it must not be used. Bangkok is within reach of the guess.
    let moved = makeShift(
      id: "moved", date: try stored("2026-12-27", in: try zone("Asia/Bangkok")),
      status: .dirty, syncedDay: "2026-12-20")
    moved.dirtyFieldKeys = [.shiftDate]
    context.insert(moved)
    try context.save()

    _ = try StoredDayAnchoring.move(in: context, from: nil, to: oslo)

    let reader = ModelContext(container)
    let shifts = try reader.fetch(FetchDescriptor<LocalUserShift>())
    XCTAssertEqual(
      shifts.first { $0.id == "pulled" }?.shiftDate, try stored("2026-12-24", in: oslo))
    let unsent = try XCTUnwrap(shifts.first { $0.id == "moved" })
    XCTAssertEqual(unsent.shiftDate, try stored("2026-12-27", in: oslo))
    XCTAssertEqual(unsent.dirtyFieldKeys, [.shiftDate])
    let storedEvent = try XCTUnwrap(reader.fetch(FetchDescriptor<LocalEvent>()).first)
    XCTAssertEqual(storedEvent.startDate, try stored("2026-12-31", in: oslo))
    XCTAssertEqual(storedEvent.endDate, try stored("2027-01-02", in: oslo))
    let rate = try XCTUnwrap(reader.fetch(FetchDescriptor<LocalWageSnapshot>()).first)
    XCTAssertEqual(rate.fromDate, try stored("2026-07-01", in: oslo))
    let payment = try XCTUnwrap(reader.fetch(FetchDescriptor<LocalPayrollAdjustment>()).first)
    XCTAssertEqual(payment.payoutDate, try stored("2026-04-15", in: oslo))
    XCTAssertEqual(payment.earnedFromDate, try stored("2026-03-01", in: oslo))
    XCTAssertEqual(payment.earnedToDate, try stored("2026-03-31", in: oslo))
  }

  func testAnUnsentDayFromAnUnknownZoneIsReadFromTheUTCMidnightNextToIt() throws {
    let withinReach = [
      "Europe/Oslo", "Europe/London", "America/New_York", "America/St_Johns", "Asia/Bangkok",
      "Asia/Kolkata", "Asia/Kathmandu", "Pacific/Honolulu", "Pacific/Auckland",
      "Pacific/Chatham", "Pacific/Apia", "Pacific/Tongatapu",
    ]
    for identifier in withinReach {
      let written = try zone(identifier)
      for day in try everyDayOf2026() {
        XCTAssertEqual(StoredDay.guessedDay(for: try stored(day, in: written)), day, identifier)
      }
    }
    // The known limit: west of -10:00 the guess is a day late, east of +13:45 a day early.
    XCTAssertEqual(
      StoredDay.guessedDay(for: try stored("2026-12-24", in: zone("Pacific/Pago_Pago"))),
      "2026-12-25")
    XCTAssertEqual(
      StoredDay.guessedDay(for: try stored("2026-12-24", in: zone("Pacific/Kiritimati"))),
      "2026-12-23")
    // A time that is no zone's midnight is not guessed at.
    XCTAssertNil(
      StoredDay.guessedDay(
        for: try stored("2026-12-24", in: zone("Europe/Oslo")).addingTimeInterval(51_187)))
  }

  // MARK: Helpers

  private func zone(_ identifier: String) throws -> TimeZone {
    try XCTUnwrap(TimeZone(identifier: identifier), identifier)
  }

  /// A day as the app stores it on a phone in `zone`.
  private func stored(_ day: String, in zone: TimeZone) throws -> Date {
    try XCTUnwrap(FormatterCache.isoDateFormatter(timeZone: zone).date(from: day), day)
  }

  /// The calendar date an instant falls on in a zone.
  private func plainDay(_ date: Date, in zone: TimeZone) -> String {
    FormatterCache.isoDateFormatter(timeZone: zone).string(from: date)
  }

  private func everyDayOf2026() throws -> [String] {
    let utc = FormatterCache.isoDateFormatter(timeZone: .gmt)
    let newYear = try XCTUnwrap(utc.date(from: "2026-01-01"))
    return (0..<365).map { utc.string(from: newYear.addingTimeInterval(Double($0) * 86_400)) }
  }

  private func makeContainer() throws -> ModelContainer {
    let schema = Schema([
      LocalJob.self, LocalUserShift.self, LocalEvent.self, LocalWageSnapshot.self,
      LocalPayrollAdjustment.self, LocalSharedShift.self,
    ])
    let configuration = ModelConfiguration(schema: schema, isStoredInMemoryOnly: true)
    return try ModelContainer(for: schema, configurations: [configuration])
  }

  private func makeShift(
    id: String,
    date: Date,
    revision: Int64 = 4,
    status: SyncStatus = .clean,
    syncedDay: String? = nil
  ) -> LocalUserShift {
    let synced = syncedDay.map { day in
      UserShiftServerSnapshot(
        jobId: nil, shiftDate: day, startTime: "09:00", endTime: "17:00", note: nil,
        customPauseWindows: nil, customSupplements: nil, updatedAt: edited, revision: revision,
        deletedAt: nil
      ).encoded()
    }
    return LocalUserShift(
      id: id, userId: userId, shiftDate: date, startTime: "09:00", endTime: "17:00",
      serverUpdatedAt: edited, serverRevision: revision, syncStatus: status,
      lastSyncedSnapshot: synced ?? Data(), localUpdatedAt: edited)
  }

  private func makeRate(id: String, from: Date?, syncedDay: String? = nil) -> LocalWageSnapshot {
    let synced = syncedDay.map { day in
      WageSnapshotServerSnapshot(
        jobId: nil, fromDate: day, hourlyWage: 200, wageLevel: nil, tariffTypeId: nil,
        supplements: Data(), taxEnabled: nil, taxPercentage: nil, breakEnabled: nil,
        breakMethod: nil, breakThresholdHours: nil, breakDeductionMinutes: nil,
        updatedAt: edited, revision: 2, deletedAt: nil
      ).encoded()
    }
    return LocalWageSnapshot(
      id: id, userId: userId, fromDate: from, hourlyWage: 200, supplements: Data(),
      serverUpdatedAt: edited, serverRevision: 2, lastSyncedSnapshot: synced ?? Data(),
      localUpdatedAt: edited)
  }

  private func makePayment(
    id: String,
    payout: Date,
    earnedFrom: Date?,
    earnedTo: Date?,
    syncedPayout: String? = nil,
    syncedEarned: (from: String, to: String)? = nil
  ) -> LocalPayrollAdjustment {
    let synced = syncedPayout.map { payoutDay in
      PayrollAdjustmentServerSnapshot(
        jobId: nil, amount: 500, currency: "kr", category: .bonus,
        taxTreatment: .grossTaxable, description: "Bonus", note: nil, curatedNote: nil,
        curatedDescription: nil, curatedLink: nil, curatedLinkTitle: nil,
        earnedFromDate: syncedEarned?.from, earnedToDate: syncedEarned?.to,
        payoutDate: payoutDay, updatedAt: edited, revision: 2, deletedAt: nil
      ).encoded()
    }
    return LocalPayrollAdjustment(
      id: id, userId: userId, amount: 500, currency: "kr", category: .bonus,
      taxTreatment: .grossTaxable, description: "Bonus", earnedFromDate: earnedFrom,
      earnedToDate: earnedTo, payoutDate: payout, serverUpdatedAt: edited, serverRevision: 2,
      lastSyncedSnapshot: synced ?? Data(), localUpdatedAt: edited)
  }

  private func makeFriendShift(id: String, date: Date) -> LocalSharedShift {
    LocalSharedShift(
      shiftId: id, ownerId: "friend-1", viewerId: userId, shiftDate: date, startTime: "09:00",
      endTime: "17:00", durationHours: 8, paidHours: 8, basePay: 0, supplementPay: 0, gross: 0,
      taxEnabled: false, taxPercentage: 0, showEarnings: false)
  }
}
