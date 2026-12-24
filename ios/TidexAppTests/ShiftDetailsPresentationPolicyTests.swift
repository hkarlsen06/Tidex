import XCTest

@testable import Tidex

internal final class ShiftDetailsPresentationPolicyTests: XCTestCase {

  internal func testSharedShiftHidesEarningsDetailsWhenOwnerDoesNotShareEarnings() {
    let policy: ShiftDetailsPresentationPolicy = ShiftDetailsPresentationPolicy(
      snapshotShareContext: .shared(owner: makeSharedUser(showEarnings: false))
    )

    XCTAssertFalse(policy.showsEarningsDetails)
  }

  internal func testAnOccurrenceKeepsItsOwnBreakAndSupplementsWhenItsTimesChange() {
    let ownBreak = CustomPauseWindows(windows: [PauseWindow(start: "12:00", end: "13:00")])
    let ownSupplements = CustomSupplementsData(rules: [
      CustomSupplementRule(from: "13:00", to: "15:00", rate: 50, percent: nil, isCustom: true)
    ])
    let pattern = RecurringShiftRow(
      id: "pattern", user_id: "user-1", job_id: "job-1", start_time: "10:00", end_time: "15:00",
      repeat_interval_weeks: 0, selected_days: ["2": "2027-01-05"], end_condition: nil,
      exclusions: nil, date_specific_pause_windows: ["2027-01-12": ownBreak],
      date_specific_supplements: ["2027-01-12": ownSupplements])
    func rules(on date: String, supplements: OptionalEdit<CustomSupplementsData> = .unchanged)
      -> (breaks: CustomPauseWindows?, supplements: CustomSupplementsData?)
    {
      ShiftEditResult(
        shiftId: "virtual", shiftDate: "2027-01-13", startTime: "10:00", endTime: "16:00",
        isVirtualShiftConversion: true, recurringId: pattern.id, originalDate: date,
        supplements: supplements
      ).replacementRules(from: pattern)
    }

    XCTAssertEqual(rules(on: "2027-01-12").breaks, ownBreak)
    XCTAssertEqual(rules(on: "2027-01-12").supplements, ownSupplements)
    XCTAssertNil(rules(on: "2027-01-12", supplements: .changed(nil)).supplements)
    XCTAssertNil(rules(on: "2027-01-19").breaks)
  }

  internal func testABreakChangedWithTheTimesGoesAlongToTheNewShift() {
    let ownBreak = CustomPauseWindows(windows: [PauseWindow(start: "12:00", end: "13:00")])
    let newBreak = CustomPauseWindows(windows: [PauseWindow(start: "14:00", end: "14:30")])
    let pattern = RecurringShiftRow(
      id: "pattern", user_id: "user-1", job_id: "job-1", start_time: "10:00", end_time: "15:00",
      repeat_interval_weeks: 0, selected_days: ["2": "2027-01-05"], end_condition: nil,
      exclusions: nil, date_specific_pause_windows: ["2027-01-12": ownBreak],
      date_specific_supplements: nil)
    func breaks(_ edit: OptionalEdit<CustomPauseWindows>) -> CustomPauseWindows? {
      ShiftEditResult(
        shiftId: "virtual", shiftDate: "2027-01-12", startTime: "10:00", endTime: "16:00",
        isVirtualShiftConversion: true, recurringId: pattern.id, originalDate: "2027-01-12",
        breaks: edit
      ).replacementRules(from: pattern).breaks
    }

    XCTAssertEqual(breaks(.changed(newBreak)), newBreak)
    XCTAssertNil(breaks(.changed(nil)), "Removing the break in the same edit removes it")
    XCTAssertEqual(breaks(.unchanged), ownBreak)
  }

  private func makeSharedUser(showEarnings: Bool = true) -> SharedUser {
    SharedUser(
      id: "11111111-2222-4333-8444-555555555555",
      email: "ask@example.com",
      phone: nil,
      firstName: "Ask",
      profilePictureUrl: nil,
      oauthAvatarUrl: nil,
      sharedAt: "2026-03-11T10:00:00Z",
      showEarnings: showEarnings,
      hidden: false
    )
  }

  deinit {
    // Required by SwiftLint for XCTestCase subclasses.
  }
}
