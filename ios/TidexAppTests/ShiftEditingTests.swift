import SwiftData
import XCTest

@testable import Tidex

/// Edits made on Home and on Shifts, from the edit form's result to the rows in the store. Both
/// screens run every case, because both must save the same thing.
@MainActor
final class ShiftEditingTests: XCTestCase {
  private let store = LocalStore.shared.storeActor

  // MARK: - Stored shifts

  func testAStoredShiftMovesAndKeepsItsNote() async throws {
    try await onEachScreen { screen, fixture in
      let shift = try await fixture.shift(on: "2026-03-30", note: "Bring keys")
      screen.show([shift])
      let changed = try await self.changedMonths {
        try await screen.updateShift(
          self.edit(shift, date: "2026-04-01", start: "10:00", end: "18:00"))
      }

      let saved = try await self.shifts(fixture)
      XCTAssertEqual(saved.count, 1)
      XCTAssertEqual(saved.first?.id, shift.id)
      XCTAssertEqual(saved.first?.shiftDate, "2026-04-01")
      XCTAssertEqual(saved.first?.startTime, "10:00")
      XCTAssertEqual(saved.first?.endTime, "18:00")
      XCTAssertEqual(saved.first?.note, "Bring keys")
      XCTAssertEqual(changed, ["2026-3", "2026-4"], "Both months must reload")
    }
  }

  func testABreakOnAStoredShiftIsSavedAndCleared() async throws {
    try await onEachScreen { screen, fixture in
      let shift = try await fixture.shift(on: "2026-03-02")
      screen.show([shift])
      try await screen.updatePause(
        ShiftPauseEditResult(target: .standalone(shiftId: shift.id), customPauseWindows: Self.lunch)
      )
      var saved = try await self.shifts(fixture)
      XCTAssertEqual(saved.first?.pauses, Self.lunch)

      try await screen.updatePause(
        ShiftPauseEditResult(target: .standalone(shiftId: shift.id), customPauseWindows: nil))
      saved = try await self.shifts(fixture)
      XCTAssertNil(saved.first?.pauses)
    }
  }

  // MARK: - One day of a pattern

  func testANewTimeOnOneDayMakesAShiftAndLeavesThePatternAlone() async throws {
    try await onEachScreen { screen, fixture in
      let pattern = try await fixture.pattern(
        notes: ["2026-03-09": "Bring keys", "2026-03-16": "Closing"])
      let day = self.occurrence(of: pattern, on: "2026-03-09", note: "Bring keys")
      screen.show([day])
      try await screen.updateShift(
        self.edit(day, start: "10:00", breaks: .changed(Self.lunch)))

      let saved = try await self.shifts(fixture)
      XCTAssertEqual(saved.count, 1)
      XCTAssertEqual(saved.first?.shiftDate, "2026-03-09")
      XCTAssertEqual(saved.first?.startTime, "10:00")
      XCTAssertEqual(saved.first?.endTime, "17:00")
      XCTAssertEqual(saved.first?.jobId, fixture.jobId)
      XCTAssertEqual(saved.first?.note, "Bring keys")
      XCTAssertEqual(saved.first?.pauses, Self.lunch)
      let left = try self.pattern(pattern.id)
      XCTAssertEqual(left.exclusions, ["2026-03-09"])
      XCTAssertEqual(left.date_specific_notes, ["2026-03-16": "Closing"])
      XCTAssertEqual(left.start_time.prefix(5), "09:00")
    }
  }

  func testOnlyANoteStaysOnThePattern() async throws {
    try await onEachScreen { screen, fixture in
      let pattern = try await fixture.pattern(notes: ["2026-03-16": "Closing"])
      let day = self.occurrence(of: pattern, on: "2026-03-09")
      screen.show([day])
      try await screen.updateShift(self.edit(day, note: .changed("Bring keys")))
      XCTAssertEqual(
        try self.pattern(pattern.id).date_specific_notes,
        ["2026-03-09": "Bring keys", "2026-03-16": "Closing"])

      try await screen.updateShift(self.edit(day, note: .changed(nil)))
      let left = try self.pattern(pattern.id)
      XCTAssertEqual(left.date_specific_notes, ["2026-03-16": "Closing"])
      XCTAssertTrue((left.exclusions ?? []).isEmpty)
      let saved = try await self.shifts(fixture)
      XCTAssertTrue(saved.isEmpty, "A note must not turn the day into a shift of its own")
    }
  }

  func testABreakOnOneDayStaysOnThePattern() async throws {
    try await onEachScreen { screen, fixture in
      let pattern = try await fixture.pattern()
      let target = ShiftPauseEditTarget.recurringOccurrence(
        recurringId: pattern.id, date: "2026-03-09")
      try await screen.updatePause(
        ShiftPauseEditResult(target: target, customPauseWindows: Self.lunch))
      XCTAssertEqual(
        try self.pattern(pattern.id).date_specific_pause_windows, ["2026-03-09": Self.lunch])

      try await screen.updatePause(ShiftPauseEditResult(target: target, customPauseWindows: nil))
      XCTAssertNil(try self.pattern(pattern.id).date_specific_pause_windows?["2026-03-09"])
      let saved = try await self.shifts(fixture)
      XCTAssertTrue(saved.isEmpty)
    }
  }

  func testAFailedConversionLeavesThePatternWhole() async throws {
    try await onEachScreen { screen, fixture in
      let pattern = try await fixture.pattern(notes: ["2026-03-09": "Bring keys"])
      let day = self.occurrence(of: pattern, on: "2026-03-09", note: "Bring keys")
      screen.show([day])
      _ = try await self.store.archiveJob(id: fixture.jobId)
      await self.assertThrows { try await screen.updateShift(self.edit(day, start: "10:00")) }
      let left = try self.pattern(pattern.id)
      XCTAssertTrue((left.exclusions ?? []).isEmpty)
      XCTAssertEqual(left.date_specific_notes, ["2026-03-09": "Bring keys"])
    }
  }

  // MARK: - Events

  func testAnEventMovesAndAMissingOneThrows() async throws {
    try await onEachScreen { screen, fixture in
      let event = try await EventsRepository.shared.createEvent(
        userId: fixture.userId, startDate: Self.day("2026-03-30"), endDate: Self.day("2026-03-31"),
        isAllDay: true, startTime: nil, endTime: nil, note: "Trip")
      screen.show(event)
      let changed = try await self.changedMonths {
        try await screen.updateEvent(self.edit(event.id, on: "2026-04-02", note: "Trip north"))
      }
      let saved = await EventsRepository.shared.getAllEventsOffMain(for: fixture.userId)
      XCTAssertEqual(saved.map(\.start_date), ["2026-04-02"])
      XCTAssertEqual(saved.map(\.end_date), ["2026-04-02"])
      XCTAssertEqual(saved.map(\.note), ["Trip north"])
      XCTAssertEqual(changed, ["2026-3", "2026-4"], "Both months must reload")

      await self.assertThrows {
        try await screen.updateEvent(self.edit("missing", on: "2026-04-02", note: "x"))
      }
    }
  }
}

// MARK: - The two screens

extension ShiftEditingTests {
  /// The parts of a view model the cases use.
  @MainActor
  private struct Screen {
    let name: String
    let show: @MainActor ([ShiftWithComputations]) -> Void
    let showEvent: @MainActor (EventRow) -> Void
    let updateShift: @MainActor (ShiftEditResult) async throws -> Void
    let updatePause: @MainActor (ShiftPauseEditResult) async throws -> Void
    let updateEvent: @MainActor (EventEditResult) async throws -> Void

    func show(_ event: EventRow) { showEvent(event) }
  }

  private func onEachScreen(_ check: @MainActor (Screen, Fixture) async throws -> Void) async throws
  {
    // A hidden tab only marks its data stale after a write, so no reload races the checks.
    let home = DashboardViewModel()
    home.isActiveTabVisible = false
    let schedule = ShiftsViewModel()
    schedule.isActiveTabVisible = false

    for name in ["Home", "Shifts"] {
      let fixture = try await Fixture.make()
      addTeardownBlock { try await fixture.delete() }
      home.cachedUserId = fixture.userId
      schedule.cachedUserId = fixture.userId
      let screen =
        name == "Home"
        ? Screen(
          name: name, show: { home.displayedMonthShifts = $0 },
          showEvent: { home.displayedMonthEvents = [$0] }, updateShift: home.updateShift,
          updatePause: home.updateShiftPause, updateEvent: home.updateEvent)
        : Screen(
          name: name, show: { schedule.shifts = $0 }, showEvent: { schedule.events = [$0] },
          updateShift: schedule.updateShift, updatePause: schedule.updateShiftPause,
          updateEvent: schedule.updateEvent)
      do {
        try await check(screen, fixture)
      } catch {
        XCTFail("\(name): \(error)")
      }
    }
  }

  /// A user with one job that has pay set up, so shifts can be added.
  private struct Fixture {
    let userId: String
    let jobId: String

    @MainActor
    static func make() async throws -> Fixture {
      let userId = UUID().lowercasedString
      let store = LocalStore.shared.storeActor
      let job = try await store.createJob(
        userId: userId, name: "Café", color: nil, currency: "kr", isDefault: true, sortOrder: 0,
        payrollDay: 15, halfTaxMonth: nil, monthlyGoal: nil)
      _ = try await SnapshotsRepository.shared.createSnapshot(
        userId: userId, jobId: job.id, hourlyWage: 200,
        supplements: SupplementRulesSnapshot(rules: []))
      return Fixture(userId: userId, jobId: job.id)
    }

    @MainActor
    func shift(on date: String, note: String? = nil) async throws -> ShiftWithComputations {
      let row = try await ShiftsRepository.shared.createShift(
        userId: userId, jobId: jobId, shiftDate: ShiftEditingTests.day(date), startTime: "09:00",
        endTime: "17:00", note: note)
      return ShiftEditingTests.displayed(row)
    }

    /// Mondays from 2 March, 09:00 to 17:00.
    @MainActor
    func pattern(notes: [String: String]? = nil) async throws -> RecurringShiftRow {
      let row = try await RecurringShiftsRepository.shared.createRecurringShift(
        userId: userId, jobId: jobId, startTime: "09:00", endTime: "17:00", repeatIntervalWeeks: 0,
        selectedDays: ["1": "2026-03-02"])
      if let notes {
        _ = try await RecurringShiftsRepository.shared.updateDateSpecificNotes(
          id: row.id, dateSpecificNotes: notes)
      }
      return row
    }

    @MainActor
    func delete() async throws {
      let context = LocalStore.shared.mainContext
      let userId = userId
      try context.delete(model: LocalUserShift.self, where: #Predicate { $0.userId == userId })
      try context.delete(model: LocalRecurringShift.self, where: #Predicate { $0.userId == userId })
      try context.delete(model: LocalEvent.self, where: #Predicate { $0.userId == userId })
      try context.delete(model: LocalWageSnapshot.self, where: #Predicate { $0.userId == userId })
      try context.delete(model: LocalJob.self, where: #Predicate { $0.userId == userId })
      try context.save()
    }
  }
}

// MARK: - Edits and stored rows

extension ShiftEditingTests {
  private static let lunch = CustomPauseWindows(windows: [PauseWindow(start: "12:00", end: "12:30")]
  )

  fileprivate static func day(_ iso: String) -> Date {
    Date.fromISODateString(iso) ?? .distantPast
  }

  fileprivate static func displayed(_ row: ShiftRow) -> ShiftWithComputations {
    ShiftWithComputations(
      shift: row,
      computed: TestFixtures.computedShift(
        id: row.id, shiftDate: row.shift_date, startTime: row.start_time, endTime: row.end_time,
        gross: 0
      ).computed,
      taxEnabled: false, taxPercentage: 0)
  }

  /// One day of a pattern, as the screens list it.
  private func occurrence(
    of pattern: RecurringShiftRow, on date: String, note: String? = nil
  ) -> ShiftWithComputations {
    var row = TestFixtures.shift(
      id: "virtual-\(pattern.id)-\(date)", shiftDate: date, startTime: pattern.start_time,
      endTime: pattern.end_time, jobId: pattern.job_id, note: note)
    row.recurring_id = pattern.id
    return Self.displayed(row)
  }

  private func edit(
    _ shift: ShiftWithComputations,
    date: String? = nil,
    start: String = "09:00",
    end: String = "17:00",
    note: OptionalEdit<String> = .unchanged,
    breaks: OptionalEdit<CustomPauseWindows> = .unchanged
  ) -> ShiftEditResult {
    ShiftEditResult(
      shiftId: shift.id, shiftDate: date ?? shift.shiftDate, startTime: start, endTime: end,
      isVirtualShiftConversion: shift.isVirtual, recurringId: shift.shift.recurring_id,
      originalDate: shift.shiftDate, note: note.applied(to: nil), noteWasEdited: note.isChanged,
      breaks: breaks)
  }

  private func edit(_ eventId: String, on date: String, note: String) -> EventEditResult {
    EventEditResult(
      eventId: eventId, startDate: date, endDate: date, isAllDay: true, startTime: nil,
      endTime: nil, note: note, notificationMinutesArray: nil, notificationAnchorTime: nil)
  }

  private struct SavedShift {
    let id: String
    let shiftDate: String
    let startTime: String
    let endTime: String
    let jobId: String?
    let note: String?
    let pauses: CustomPauseWindows?
  }

  private func shifts(_ fixture: Fixture) async throws -> [SavedShift] {
    ShiftsRepository.shared.getAllShifts(for: fixture.userId).map {
      SavedShift(
        id: $0.id, shiftDate: $0.shift_date, startTime: String($0.start_time.prefix(5)),
        endTime: String($0.end_time.prefix(5)), jobId: $0.job_id, note: $0.note,
        pauses: $0.custom_pause_windows)
    }
  }

  private func pattern(_ id: String) throws -> RecurringShiftRow {
    try XCTUnwrap(RecurringShiftsRepository.shared.getRecurringShift(id: id))
  }

  /// The months named by the notification a save posts.
  private func changedMonths(_ save: () async throws -> Void) async throws -> [String] {
    var months: Set<String> = []
    let observer = NotificationCenter.default.addObserver(
      forName: .shiftsDidChange, object: nil, queue: nil
    ) { notification in
      let context = ShiftChangeContext.parse(from: notification)
      MainActor.assumeIsolated {
        months.formUnion(context.affectedMonths.map { "\($0.year)-\($0.month)" })
      }
    }
    defer { NotificationCenter.default.removeObserver(observer) }
    try await save()
    return months.sorted()
  }

  private func assertThrows(_ save: () async throws -> Void) async {
    do {
      try await save()
      XCTFail("Expected the edit to fail")
    } catch {}
  }
}
