import XCTest

@testable import Tidex

final class PayrollEngineDateLogicTests: XCTestCase {
  func testPayrollDateAdjusterClampsThirtyFirstToFebruaryMonthEndBeforeWeekendAdjustment() {
    let date = PayrollDateAdjuster.adjustPayrollDate(
      payrollDay: 31,
      month: 2,
      year: 2_026
    )

    XCTAssertEqual(date.toISODateString(), "2026-02-27")
  }

  func testPayrollDateAdjusterKeepsLeapDayWhenValidPayrollDay() {
    let date = PayrollDateAdjuster.adjustPayrollDate(
      payrollDay: 29,
      month: 2,
      year: 2_028
    )

    XCTAssertEqual(date.toISODateString(), "2028-02-29")
  }

  func testDashboardPayrollSelectorAdvancesWhenAdjustedMonthEndPayoutPassed() throws {
    let selection = try XCTUnwrap(
      DashboardPayrollSelector.select(
        displayYM: (year: 2_026, month: 5),
        jobs: [payrollJob(id: "job-1", payrollDay: 31)],
        fallbackPayrollDay: 15,
        isViewingCurrentMonth: true,
        now: try date("2026-05-31")
      ))

    XCTAssertEqual(selection.payoutYear, 2_026)
    XCTAssertEqual(selection.payoutMonth, 6)
    XCTAssertEqual(selection.payoutDate.toISODateString(), "2026-06-30")
    XCTAssertEqual(selection.windowsByJobId.values.first?.start, "2026-05-01")
    XCTAssertEqual(selection.jobIds, ["job-1"])
  }

  // swiftlint:disable:next explicit_acl
  func testDashboardPayrollPreviousPassedSelectionsReturnLatestPassedCurrentMonthPayout() throws {
    let selections: [DashboardPayrollSelection] = DashboardPayrollSelector.previousPassedSelections(
      displayYM: (year: 2_026, month: 5),
      jobs: [
        payrollJob(id: "passed", payrollDay: 10),
        payrollJob(id: "upcoming", payrollDay: 20),
      ],
      fallbackPayrollDay: 15,
      now: try date("2026-05-12")
    )

    XCTAssertEqual(selections.map { $0.payoutDate.toISODateString() }, ["2026-05-08"])
    XCTAssertEqual(selections.first?.jobIds, ["passed"])
  }

  // swiftlint:disable:next explicit_acl
  func testDashboardPayrollPreviousPassedSelectionsIgnoreTodayUntilDateHasPassed() throws {
    let selections: [DashboardPayrollSelection] = DashboardPayrollSelector.previousPassedSelections(
      displayYM: (year: 2_026, month: 5),
      jobs: [payrollJob(id: "job-1", payrollDay: 12)],
      fallbackPayrollDay: 15,
      now: try date("2026-05-12")
    )

    XCTAssertTrue(selections.isEmpty)
  }

  func testDashboardPayrollPreviousPayoutStartUsesAdjustedPriorPayrollDate() throws {
    let job = payrollJob(id: "job-1", payrollDay: 31)
    let selection = try XCTUnwrap(
      DashboardPayrollSelector.select(
        displayYM: (year: 2_026, month: 5),
        jobs: [job],
        fallbackPayrollDay: 15,
        isViewingCurrentMonth: true,
        now: try date("2026-05-31")
      ))

    let startDate = try XCTUnwrap(
      DashboardPayrollSelector.previousPayoutStartDate(
        for: selection,
        jobs: [job],
        fallbackPayrollDay: 15
      ))

    XCTAssertEqual(startDate.toISODateString(), "2026-05-29")
  }

  func testDashboardPayrollSelectorUsesLaterCurrentMonthJobWhenEarlierJobPassed() throws {
    let selection = try XCTUnwrap(
      DashboardPayrollSelector.select(
        displayYM: (year: 2_026, month: 5),
        jobs: [
          payrollJob(id: "passed", payrollDay: 10),
          payrollJob(id: "upcoming", payrollDay: 20),
        ],
        fallbackPayrollDay: 15,
        isViewingCurrentMonth: true,
        now: try date("2026-05-12")
      ))

    XCTAssertEqual(selection.payoutMonth, 5)
    XCTAssertEqual(selection.payoutDate.toISODateString(), "2026-05-20")
    XCTAssertEqual(selection.windowsByJobId.values.first?.start, "2026-04-01")
    XCTAssertEqual(selection.jobIds, ["upcoming"])
  }

  private func payrollJob(id: String, payrollDay: Int) -> Job {
    TestFixtures.job(id: id, isDefault: id == "job-1" || id == "passed", payrollDay: payrollDay)
  }

  private func date(_ isoDate: String) throws -> Date {
    try XCTUnwrap(Date.fromISODateString(isoDate))
  }
}
