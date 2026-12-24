import XCTest

@testable import Tidex

final class HomeScheduleLoadingHelperTests: XCTestCase {

  @MainActor
  func testScheduleResolvesItsLocalOwnerWithoutAFreshToken() async throws {
    let suite = "HomeScheduleLoadingHelperTests.\(UUID().uuidString)"
    let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }
    let manager = try await storedIdentity(isImpersonating: false, defaults: defaults)
    let model = ShiftsViewModel(authSessionManager: manager)

    do {
      let owner = try await model.getCurrentUserId()
      XCTAssertEqual(owner, "schedule-owner")
    } catch {
      XCTFail("Schedule could not reload its owner's local shifts without a fresh token: \(error)")
    }
  }

  @MainActor
  func testScheduleCannotResolveAStoredImpersonatedTargetAfterActivation() async throws {
    let suite = "HomeScheduleLoadingHelperTests.\(UUID().uuidString)"
    let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }
    let manager = try await storedIdentity(isImpersonating: true, defaults: defaults)
    let model = ShiftsViewModel(authSessionManager: manager)

    let owner = try? await model.getCurrentUserId()
    XCTAssertNil(owner, "Schedule must verify an impersonated account remotely before reading it")
  }

  @MainActor
  func testDeleteCoversSelectedDaysInAMonthThatIsNoLongerOnScreen() async throws {
    let suite = "HomeScheduleLoadingHelperTests.\(UUID().uuidString)"
    let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }
    let model = ShiftsViewModel(
      authSessionManager: try await storedIdentity(isImpersonating: false, defaults: defaults))
    func shift(_ id: String, _ date: String) -> ShiftWithComputations {
      TestFixtures.computedShift(
        id: id, shiftDate: date, startTime: "08:00", endTime: "12:00", gross: 800)
    }

    // Two shifts on one November day are selected, then the user moves to December.
    model.committedYear = 2_026
    model.committedMonth = 11
    model.shifts = [shift("a", "2026-11-30"), shift("b", "2026-11-30")]
    model.selectedDates = ["2026-11-30"]
    model.committedMonth = 12
    model.shifts = [shift("c", "2026-12-01"), shift("d", "2026-12-02")]
    model.selectedDates.insert("2026-12-01")

    // Two days are selected, and they hold three shifts.
    XCTAssertEqual(Set(model.selectedShifts.map(\.id)), ["a", "b", "c"])

    model.selectedDates.remove("2026-11-30")
    XCTAssertEqual(model.selectedShifts.map(\.id), ["c"])
  }

  @MainActor
  func testAShiftEndingAt2400IsTheNextUpcomingShift() async throws {
    let suite = "HomeScheduleLoadingHelperTests.\(UUID().uuidString)"
    let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }
    let model = ShiftsViewModel(
      authSessionManager: try await storedIdentity(isImpersonating: false, defaults: defaults))
    let calendar = Calendar.gregorianCurrent
    let today = Date().toISODateString()
    let tomorrow = try XCTUnwrap(calendar.date(byAdding: .day, value: 1, to: Date()))
      .toISODateString()
    // Today's shift ends at the coming midnight, so it has not ended whenever this runs.
    let shifts = [
      TestFixtures.computedShift(
        id: "tomorrow", shiftDate: tomorrow, startTime: "08:00", endTime: "12:00", gross: 0),
      TestFixtures.computedShift(
        id: "tonight", shiftDate: today, startTime: "16:00", endTime: "24:00", gross: 0),
    ]

    XCTAssertEqual(model.findNextUpcomingShift(in: shifts)?.id, "tonight")
  }

  @MainActor
  private func storedIdentity(isImpersonating: Bool, defaults: UserDefaults) async throws
    -> AuthSessionManager
  {
    let user = AuthUser(
      id: "schedule-owner", email: nil, name: nil, avatarUrl: nil, role: nil,
      termsAcceptedAt: nil, finishedOnboarding: true, isImpersonating: isImpersonating,
      actorId: isImpersonating ? "administrator" : "schedule-owner")
    let writer = AuthSessionManager(
      activeSessionId: { "session" }, activeClerkUserId: { "clerk-user" },
      defaults: defaults, lookupUser: { user })
    _ = try await writer.currentUser(clerkUserId: "clerk-user", sessionId: "session")
    let offline = AuthSessionManager(
      activeSessionId: { "session" }, activeClerkUserId: { "clerk-user" },
      defaults: defaults, lookupUser: { throw URLError(.notConnectedToInternet) })
    offline.invalidateRemoteIdentity()
    return offline
  }

  func testShiftChangeContextBuildsAllAffectedMonthsForDateRange() throws {
    let january: ShiftChangeAffectedMonth = try XCTUnwrap(
      ShiftChangeAffectedMonth(year: 2_026, month: 1)
    )
    let february: ShiftChangeAffectedMonth = try XCTUnwrap(
      ShiftChangeAffectedMonth(year: 2_026, month: 2)
    )
    let march: ShiftChangeAffectedMonth = try XCTUnwrap(
      ShiftChangeAffectedMonth(year: 2_026, month: 3)
    )

    let context = ShiftChangeContext.affecting(
      isoDateRangeStart: "2026-01-31",
      end: "2026-03-01"
    )

    XCTAssertFalse(context.requiresFullReload)
    XCTAssertEqual(context.affectedMonths, [january, february, march])
  }

  func testDashboardDependencyIncludesDisplayedAndPreviousMonthsOnly() throws {
    func dependsOn(month: Int) throws -> Bool {
      HomeScheduleAffectedMonthResolver.dashboardDisplayedMonthDepends(
        on: [try XCTUnwrap(ShiftChangeAffectedMonth(year: 2_026, month: month))],
        displayYear: 2_026,
        displayMonth: 5
      )
    }

    XCTAssertTrue(try dependsOn(month: 4))
    XCTAssertTrue(try dependsOn(month: 5))
    XCTAssertFalse(try dependsOn(month: 6))
    // A 16th-to-15th period paid the month after reaches two months back.
    XCTAssertTrue(try dependsOn(month: 3))
    XCTAssertFalse(try dependsOn(month: 2))
  }

  func testCurrentMonthDependsOnTheMonthsSearchedForTheNextPayout() throws {
    let now = try XCTUnwrap(Date.fromISODateString("2026-05-20"))
    func dependsOn(month: Int) throws -> Bool {
      HomeScheduleAffectedMonthResolver.dashboardDisplayedMonthDepends(
        on: [try XCTUnwrap(ShiftChangeAffectedMonth(year: 2_026, month: month))],
        displayYear: 2_026, displayMonth: 5, now: now)
    }

    XCTAssertTrue(try dependsOn(month: 6))
    XCTAssertTrue(try dependsOn(month: 8))
    XCTAssertFalse(try dependsOn(month: 9))
  }

  func testScheduleInvalidatesAffectedMonthAndAdjacentDisplayMonths() throws {
    let april: ShiftChangeAffectedMonth = try XCTUnwrap(
      ShiftChangeAffectedMonth(year: 2_026, month: 4)
    )
    let may: ShiftChangeAffectedMonth = try XCTUnwrap(
      ShiftChangeAffectedMonth(year: 2_026, month: 5)
    )
    let june: ShiftChangeAffectedMonth = try XCTUnwrap(
      ShiftChangeAffectedMonth(year: 2_026, month: 6)
    )

    let affectedDisplayMonths = HomeScheduleAffectedMonthResolver.scheduleDisplayMonthsAffected(
      by: [may]
    )

    XCTAssertEqual(affectedDisplayMonths, [april, may, june])
  }

  func testSyncSummaryBuildsTargetedContextsForDatedTables() throws {
    let may: ShiftChangeAffectedMonth = try XCTUnwrap(
      ShiftChangeAffectedMonth(year: 2_026, month: 5)
    )
    let summary = syncSummary(
      tableResults: [
        pullResult(table: .userShifts, rowsProcessed: 1, affectedMonths: [may])
      ]
    )

    XCTAssertEqual(summary.dashboardChangeContext, .affecting(months: [may]))
    XCTAssertEqual(summary.scheduleChangeContext, .affecting(months: [may]))
  }

  private func syncSummary(
    tableResults: [TablePullResult] = [],
    pushResults: [TablePushResult] = []
  ) -> SyncCompletionSummary {
    SyncCompletionSummary(
      reason: .foreground,
      userId: "user-1",
      tableResults: tableResults,
      pushResults: pushResults
    )
  }

  private func pullResult(
    table: SyncTable,
    rowsProcessed: Int,
    affectedMonths: Set<ShiftChangeAffectedMonth> = []
  ) -> TablePullResult {
    TablePullResult(
      table: table,
      rowsProcessed: rowsProcessed,
      lastUpdatedAt: nil,
      lastUpdatedAtTieId: nil,
      maxRevision: 0,
      newConflicts: 0,
      autoMerged: 0,
      affectedMonths: affectedMonths
    )
  }
}
