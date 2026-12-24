import SwiftUI
import XCTest

@testable import Tidex

@MainActor
final class AddShiftSubmissionTests: XCTestCase {
  private enum SaveFailure: Error {
    case unavailable
  }

  func testEarningsPreviewUsesTheWorkplacesPayoutTaxSettings() throws {
    let settings = try JSONDecoder().decode(
      UserSettings.self,
      from: Data(#"{"user_id":"user-1","theme":"system","half_tax_month":11}"#.utf8))
    for halfTaxMonth: Int? in [11, nil] {
      let job = TestFixtures.job(id: "job", isDefault: true, halfTaxMonth: halfTaxMonth)
      let snapshots = [
        TestFixtures.wageSnapshot(
          taxEnabled: true, taxPercentage: 20, breakEnabled: false, jobId: job.id),
        TestFixtures.wageSnapshot(
          fromDate: "2026-11-01", taxEnabled: true, taxPercentage: 30,
          breakEnabled: false, jobId: job.id),
      ]
      let preview = try XCTUnwrap(
        AddShiftViewModel.computeEarningsForDate(
          "2026-10-31", startTime: "22:00", endTime: "02:00",
          context: .init(
            requiresExplicitJobSelection: false, selectedJobId: job.id, effectiveJobId: job.id,
            snapshots: snapshots, jobs: [job], configuredJobIds: [job.id], settings: settings)))
      XCTAssertEqual(preview.gross, 800, accuracy: 0.001)
      XCTAssertEqual(preview.net, halfTaxMonth == 11 ? 680 : 560, accuracy: 0.001)
    }
  }

  func testCalendarPreviewHalvesTaxInTheHalfTaxMonth() throws {
    let settings = try JSONDecoder().decode(
      UserSettings.self, from: Data(#"{"user_id":"user-1","theme":"system"}"#.utf8))
    // Paid on the 25th of the next month, so November's shift gets December's half tax.
    let job = TestFixtures.job(id: "job", isDefault: true, halfTaxMonth: 12)
    let snapshot = TestFixtures.wageSnapshot(
      taxEnabled: true, taxPercentage: 30, breakEnabled: false, jobId: job.id)
    func net(month: Int, date: String) -> Double? {
      DraftShiftPricing.compute(
        year: 2_026, month: month, shifts: [], recurring: [],
        draft: .shifts([
          DraftShiftPricing.draftShift(
            date: date, startTime: "08:00", endTime: "16:00", jobId: job.id)
        ]),
        snapshots: [snapshot], jobs: [job], settings: settings
      ).earningsByDate[date]?.net
    }

    let november = net(month: 11, date: "2026-11-25")
    let december = net(month: 12, date: "2026-12-02")

    XCTAssertEqual(try XCTUnwrap(november), 1_360, accuracy: 0.001)
    XCTAssertEqual(try XCTUnwrap(december), 1_120, accuracy: 0.001)
  }

  func testPreviewPaysTheOvertimeTheShiftWillGetOnceSaved() throws {
    let job = TestFixtures.job(id: "job", isDefault: true)
    let snapshot = TestFixtures.wageSnapshot(
      hourlyWage: 200, breakEnabled: false, jobId: job.id, overtime: .seededDefaults)
    // Forty hours from Monday 29 June to Thursday 2 July, so the whole Friday is overtime.
    let saved = ["2026-06-29", "2026-06-30", "2026-07-01", "2026-07-02"].map {
      TestFixtures.shift(shiftDate: $0, startTime: "08:00", endTime: "18:00", jobId: job.id)
    }
    func price(_ draft: DraftShiftPricing.Draft) -> DraftShiftPricing {
      DraftShiftPricing.compute(
        year: 2_026, month: 7, shifts: saved, recurring: [], draft: draft,
        snapshots: [snapshot], jobs: [job], settings: nil)
    }
    let friday = "2026-07-03"
    let single = price(
      .shifts([
        DraftShiftPricing.draftShift(
          date: friday, startTime: "08:00", endTime: "12:00", jobId: job.id)
      ]))
    let repeating = price(
      .pattern(
        DraftShiftPricing.draftPattern(
          startTime: "08:00", endTime: "12:00", jobId: job.id, repeatInterval: 0,
          selectedDays: [RecurringAnchorSelection.weekdayKey(for: friday): friday],
          endCondition: nil)))

    let gross = try XCTUnwrap(single.earningsByDate[friday]).gross
    XCTAssertGreaterThan(gross, 800, "Four hours at 200 is 800 before overtime")
    XCTAssertEqual(try XCTUnwrap(single.totals.secondary), gross, accuracy: 0.001)
    XCTAssertEqual(try XCTUnwrap(single.totals.primary), 4_000 + gross, accuracy: 0.001)
    // The first Friday follows the full week. The next one stands alone in its week.
    XCTAssertEqual(try XCTUnwrap(repeating.earningsByDate[friday]).gross, gross, accuracy: 0.001)
    XCTAssertEqual(
      try XCTUnwrap(repeating.earningsByDate["2026-07-10"]).gross, 800, accuracy: 0.001)
  }

  func testPreviewTotalCountsAnOverlapBetweenTwoJobsOnce() throws {
    let jobs = [
      TestFixtures.job(id: "a", isDefault: true), TestFixtures.job(id: "b", isDefault: false),
    ]
    let pricing = DraftShiftPricing.compute(
      year: 2_026, month: 7,
      shifts: [
        TestFixtures.shift(
          shiftDate: "2026-07-06", startTime: "08:00", endTime: "16:00", jobId: "a")
      ],
      recurring: [],
      draft: .shifts([
        DraftShiftPricing.draftShift(
          date: "2026-07-06", startTime: "12:00", endTime: "16:00", jobId: "b")
      ]),
      snapshots: jobs.map {
        TestFixtures.wageSnapshot(hourlyWage: 200, breakEnabled: false, jobId: $0.id)
      },
      jobs: jobs, settings: nil)

    // The cheaper shift counts, as in the saved month, so the draft adds nothing.
    XCTAssertEqual(try XCTUnwrap(pricing.totals.primary), 800, accuracy: 0.001)
    XCTAssertNil(pricing.totals.secondary)
  }

  func testTypingOverSelectedMinutesKeepsTheHour() {
    var text = "08:45"
    func field() -> (TimeTextField.Coordinator, UITextField) {
      let coordinator = TimeTextField(
        text: Binding(get: { text }, set: { text = $0 }), field: .start,
        focusController: TimeInputFocusController(), placeholder: "", label: "",
        onTextChange: { _ in }
      ).makeCoordinator()
      let textField = UITextField()
      textField.text = text
      coordinator.textFieldDidBeginEditing(textField)
      return (coordinator, textField)
    }

    let (minutes, minutesField) = field()
    _ = minutes.textField(
      minutesField, shouldChangeCharactersIn: NSRange(location: 3, length: 2),
      replacementString: "3")
    _ = minutes.textField(
      minutesField, shouldChangeCharactersIn: NSRange(location: text.count, length: 0),
      replacementString: "0")
    XCTAssertEqual(text, "08:30")

    let (whole, wholeField) = field()
    _ = whole.textField(
      wholeField, shouldChangeCharactersIn: NSRange(location: 5, length: 0), replacementString: "2")
    XCTAssertEqual(text, "2")
  }

  func testPartialSaveRetainsOnlyUnsavedDatesAndRetryDoesNotDuplicateShifts() async throws {
    let (model, defaults) = try makeModel()
    defer { model.clearDraft() }
    let dates = ["2026-09-30", "2026-10-01", "2026-10-02"]
    model.selectedDates = Set(dates)
    var saved: [String] = []

    do {
      try await model.saveSelectedSingleShifts { date in
        let iso = date.toISODateString()
        XCTAssertEqual(model.selectedDates, Set(dates), "No day clears before the save ends")
        if iso == dates[1] {
          throw SaveFailure.unavailable
        }
        saved.append(iso)
      }
      XCTFail("Expected the October shift to fail")
    } catch SaveFailure.unavailable {}

    XCTAssertEqual(saved, [dates[0]])
    XCTAssertEqual(model.selectedDates, Set(dates.suffix(2)))
    let data = try XCTUnwrap(defaults.data(forKey: ShiftDraft.userDefaultsKey))
    let draft = try JSONDecoder().decode(ShiftDraft.self, from: data)
    XCTAssertEqual(Set(draft.selectedDates), Set(dates.suffix(2)))

    try await model.saveSelectedSingleShifts { date in
      saved.append(date.toISODateString())
    }

    XCTAssertEqual(saved, dates, "Retry must never save September a second time")
    XCTAssertTrue(model.selectedDates.isEmpty)
    XCTAssertNil(defaults.data(forKey: ShiftDraft.userDefaultsKey))
  }

  func testDraftSavedWhileSavingNeverBringsBackASavedDate() async throws {
    let (model, defaults) = try makeModel()
    defer { model.clearDraft() }
    let dates = ["2026-11-02", "2026-11-04"]
    model.selectedDates = Set(dates)

    do {
      try await model.saveSelectedSingleShifts { date in
        guard date.toISODateString() == dates[1] else { return }
        // A write slower than the draft debounce, then a crash before it finishes.
        try await Task.sleep(for: .nanoseconds(Int64(AddShiftViewModel.draftSaveDebounceDelay) * 2))
        throw SaveFailure.unavailable
      }
      XCTFail("Expected the second shift to fail")
    } catch SaveFailure.unavailable {}

    let data = try XCTUnwrap(defaults.data(forKey: ShiftDraft.userDefaultsKey))
    let draft = try JSONDecoder().decode(ShiftDraft.self, from: data)
    XCTAssertEqual(draft.selectedDates, [dates[1]], "A retry must not save November 2 again")
  }

  func testOvernightEventExplainsWhyItCannotBeSaved() throws {
    let (model, _) = try makeModel()
    defer { model.clearDraft() }
    model.mode = .events
    model.eventNote = "Dentist"
    model.startTime = try time(hour: 22)
    model.endTime = try time(hour: 2)

    XCTAssertTrue(model.eventTimesCrossMidnight)
    XCTAssertFalse(model.canSubmitEvent)
    XCTAssertEqual(model.submitBlockers, [.eventCrossesMidnight])

    model.endTime = try time(hour: 23)
    XCTAssertFalse(model.eventTimesCrossMidnight)
    XCTAssertTrue(model.submitBlockers.isEmpty)

    // Ending at midnight is the end of the same day, not an overnight event.
    model.endTime = try time(hour: 0)
    XCTAssertFalse(model.eventTimesCrossMidnight)

    model.endTime = nil
    XCTAssertFalse(model.eventTimesCrossMidnight)
    XCTAssertEqual(model.submitBlockers, [.missingTimes])
  }

  func testATimedEventNeedsAPickedDateWhileAnotherMonthIsOnScreen() throws {
    let (model, _) = try makeModel()
    let shown = (year: model.displayYear, month: model.displayMonthNumber)
    defer {
      model.clearDraft()
      model.monthContext.navigateTo(year: shown.year, month: shown.month)
    }
    model.mode = .events
    model.eventNote = "Dentist"
    model.startTime = try time(hour: 9)
    model.endTime = try time(hour: 10)

    // Today is the date until one is picked, and three months on it is nowhere on screen.
    let calendar = Calendar.gregorianCurrent
    let later = try XCTUnwrap(calendar.date(byAdding: .month, value: 3, to: Date()))
    let month = calendar.dateComponents([.year, .month], from: later)
    model.monthContext.navigateTo(
      year: try XCTUnwrap(month.year), month: try XCTUnwrap(month.month))
    XCTAssertEqual(model.submitBlockers, [.noEventDate])
    XCTAssertFalse(model.canSubmitEvent)

    let picked = String(
      format: "%04d-%02d-15", try XCTUnwrap(month.year), try XCTUnwrap(month.month))
    model.toggleEventCalendarDate(picked)
    XCTAssertEqual(model.eventDate.toISODateString(), picked)
    XCTAssertTrue(model.submitBlockers.isEmpty)
    XCTAssertTrue(model.canSubmitEvent)
  }

  func testARestoredDraftOpensOnTheMonthOfItsEarliestDate() throws {
    let (first, defaults) = try makeModel()
    let shown = (year: first.displayYear, month: first.displayMonthNumber)
    defer {
      first.clearDraft()
      first.monthContext.navigateTo(year: shown.year, month: shown.month)
    }
    first.selectedDates = ["2027-03-10", "2027-02-20"]
    first.saveDraft()

    // Another tab left the calendar on a month with none of the drafted dates.
    let restored = AddShiftViewModel(draftDefaults: defaults)
    restored.monthContext.navigateTo(year: 2_026, month: 6)
    restored.loadDraft()

    XCTAssertEqual(restored.selectedDates, ["2027-03-10", "2027-02-20"])
    XCTAssertEqual([restored.displayYear, restored.displayMonthNumber], [2_027, 2])
  }

  func testAddingAShiftIgnoresTheDateOfADraftedEvent() throws {
    let (first, defaults) = try makeModel()
    let shown = (year: first.displayYear, month: first.displayMonthNumber)
    defer {
      first.clearDraft()
      first.monthContext.navigateTo(year: shown.year, month: shown.month)
    }
    first.mode = .events
    first.eventDate = try XCTUnwrap(Date.fromISODateString("2027-02-20"))
    first.saveDraft()

    // "Add shift" in an empty month asks for a single shift and names no date.
    let opened = AddShiftViewModel(draftDefaults: defaults)
    defer { opened.clearDraft() }
    opened.monthContext.navigateTo(year: 2_025, month: 12)
    opened.applyDeepLink(mode: .single, date: nil)
    opened.loadDraft()

    XCTAssertEqual(opened.mode, .single)
    XCTAssertEqual(opened.selectedDates, [])
    XCTAssertEqual([opened.displayYear, opened.displayMonthNumber], [2_025, 12])
  }

  func testPaymentNamesMatchWholeWordsAndKeepRealEmployerNamesPossible() {
    XCTAssertTrue(AddShiftViewModel.hasPaymentLikeName("NAV"))
    XCTAssertTrue(AddShiftViewModel.hasPaymentLikeName("Quarterly bonuses"))
    XCTAssertFalse(AddShiftViewModel.hasPaymentLikeName("Naval services"))
    XCTAssertFalse(AddShiftViewModel.hasPaymentLikeName("Bonusteel"))
  }

  func testPaymentOverlapAcrossMidnightAndMonthBoundaryDoesNotIncludeAdjacentHours() {
    let shift = ShiftRow(
      id: "overnight", user_id: nil, job_id: "job",
      shift_date: "2026-10-31", start_time: "22:00", end_time: "06:00", custom_supplements: nil)
    XCTAssertEqual(
      ShiftConflictDetector.detectConflicts(
        dates: ["2026-11-01"],
        startTime: "01:00", endTime: "05:00", existingShifts: [shift]), ["2026-11-01"])
    XCTAssertTrue(
      ShiftConflictDetector.detectConflicts(
        dates: ["2026-11-01"],
        startTime: "06:00", endTime: "09:00", existingShifts: [shift]
      ).isEmpty)
  }

  private func time(hour: Int) throws -> Date {
    try XCTUnwrap(Calendar.current.date(bySettingHour: hour, minute: 0, second: 0, of: .now))
  }

  private func makeModel() throws -> (AddShiftViewModel, UserDefaults) {
    let defaults = try XCTUnwrap(
      UserDefaults(suiteName: "AddShiftSubmissionTests.\(UUID().uuidString)"))
    return (AddShiftViewModel(draftDefaults: defaults), defaults)
  }
}

extension AddShiftSubmissionTests {
  func testALinkWithAModeAndADateOpensThatModeOnThatDate() throws {
    let (model, _) = try makeModel()
    let shown = (year: model.displayYear, month: model.displayMonthNumber)
    defer {
      model.clearDraft()
      model.monthContext.navigateTo(year: shown.year, month: shown.month)
    }
    // Add is already open and loaded when the link arrives.
    model.hasLoadedInitialData = true

    model.applyDeepLink(mode: .events, date: "2026-12-01")
    XCTAssertEqual(model.mode, .events)
    XCTAssertEqual(model.eventDate.toISODateString(), "2026-12-01")

    model.applyDeepLink(mode: .recurring, date: "2027-01-12")
    XCTAssertEqual(model.mode, .recurring)
    XCTAssertEqual(model.displayMonthNumber, 1)

    model.applyDeepLink(mode: nil, date: "2027-01-13")
    XCTAssertEqual(model.mode, .single)
    XCTAssertEqual(model.selectedDates, ["2027-01-13"])
  }

  func testARepeatingShiftIsCheckedAgainstAnotherInEveryMonthItRuns() {
    // Every Tuesday from 6 January 2026.
    let tuesdays = RecurringShiftRow(
      id: "tuesdays", user_id: "user-1", job_id: "job",
      start_time: "08:00", end_time: "16:00", repeat_interval_weeks: 0,
      selected_days: ["2": "2026-01-06"], end_condition: nil, exclusions: nil,
      date_specific_pause_windows: nil, date_specific_supplements: nil)
    // A new weekly shift from Tuesday 20 January, for a month. 17 February is earlier in its
    // month than the 20th.
    let dates = ["2026-01-20", "2026-01-27", "2026-02-03", "2026-02-10", "2026-02-17"]

    XCTAssertEqual(
      ShiftConflictDetector.detectConflicts(
        dates: dates, startTime: "09:00", endTime: "17:00", existingShifts: [],
        existingRecurringShifts: [tuesdays]),
      Set(dates))
    XCTAssertEqual(
      ShiftConflictDetector.detectConflicts(
        dates: ["2026-01-30", "2026-02-03"], startTime: "09:00", endTime: "17:00",
        existingShifts: [], existingRecurringShifts: [tuesdays]),
      ["2026-02-03"])
  }

  func testAShiftInAnotherCurrencyIsNotAddedToTheMonthsTotal() throws {
    let jobs = [
      TestFixtures.job(id: "kroner", isDefault: true, currency: "kr"),
      TestFixtures.job(id: "dollars", isDefault: false, currency: "$"),
    ]
    let pricing = DraftShiftPricing.compute(
      year: 2_026, month: 7,
      shifts: [
        TestFixtures.shift(
          shiftDate: "2026-07-06", startTime: "08:00", endTime: "16:00", jobId: "kroner")
      ],
      recurring: [],
      draft: .shifts([
        DraftShiftPricing.draftShift(
          date: "2026-07-07", startTime: "08:00", endTime: "12:00", jobId: "dollars")
      ]),
      snapshots: [
        TestFixtures.wageSnapshot(hourlyWage: 200, breakEnabled: false, jobId: "kroner"),
        TestFixtures.wageSnapshot(hourlyWage: 30, breakEnabled: false, jobId: "dollars"),
      ],
      jobs: jobs, settings: nil)

    XCTAssertEqual(
      try XCTUnwrap(pricing.totals.primary), 1_600, accuracy: 0.001,
      "1 600 kr and 120 $ are not 1 720 kr")
    XCTAssertEqual(pricing.totals.primaryCurrency, "kr")
    XCTAssertEqual(try XCTUnwrap(pricing.totals.secondary), 120, accuracy: 0.001)
    XCTAssertEqual(pricing.totals.secondaryCurrency, "$")
  }
}
