import XCTest

@testable import Tidex

final class WageChangePlannerTests: XCTestCase {
  private let baseline = TestFixtures.wageSnapshot(
    id: "baseline", hourlyWage: 200, taxEnabled: true, taxPercentage: 20)

  func testNewChangeCopiesTheEntryInEffectAndChangesOnlyTheEditedSection() throws {
    let raise = TestFixtures.wageSnapshot(
      id: "raise", fromDate: "2027-01-01", hourlyWage: 250, taxEnabled: true, taxPercentage: 30)
    var settings = WageSnapshotEditorInput(from: baseline)
    settings.breakDeductionMinutes = 45

    let writes = try WageChangePlanner.writes(
      for: .startingOn("2026-12-01"), settings: settings, in: [raise, baseline])
    let result = applying(writes, to: [raise, baseline])

    let december = try XCTUnwrap(entry(on: "2026-12-15", in: result))
    XCTAssertEqual(december.from_date, "2026-12-01")
    XCTAssertEqual(december.hourly_wage, 200)
    XCTAssertEqual(december.effectiveTaxPercentage, 20)
    XCTAssertEqual(december.effectiveBreakDeductionMinutes, 45)
    XCTAssertEqual(entry(on: "2026-11-30", in: result)?.effectiveBreakDeductionMinutes, 30)
    XCTAssertEqual(result.count, 3)
  }

  func testChangeOnADateThatAlreadyHasAnEntryUpdatesThatEntry() throws {
    let raise = TestFixtures.wageSnapshot(
      id: "raise", fromDate: "2026-12-01", hourlyWage: 250, taxEnabled: true, taxPercentage: 20)
    var settings = WageSnapshotEditorInput(from: raise)
    settings.taxPercentage = 25

    let writes = try WageChangePlanner.writes(
      for: .startingOn("2026-12-01"), settings: settings, in: [raise, baseline])
    let result = applying(writes, to: [raise, baseline])

    XCTAssertEqual(result.count, 2)
    let december = try XCTUnwrap(entry(on: "2026-12-01", in: result))
    XCTAssertEqual(december.id, "raise")
    XCTAssertEqual(december.hourly_wage, 250)
    XCTAssertEqual(december.effectiveTaxPercentage, 25)
  }

  func testTaxChangeIsNotUndoneByAnAlreadyScheduledRaise() throws {
    let scheduledRaise = TestFixtures.wageSnapshot(
      id: "raise", fromDate: "2027-01-01", hourlyWage: 220, taxEnabled: true, taxPercentage: 20)
    var settings = WageSnapshotEditorInput(from: baseline)
    settings.taxPercentage = 25

    let writes = try WageChangePlanner.writes(
      for: .startingOn("2026-12-01"), settings: settings, in: [scheduledRaise, baseline])
    let result = applying(writes, to: [scheduledRaise, baseline])

    let afterRaise = try XCTUnwrap(entry(on: "2027-02-01", in: result))
    XCTAssertEqual(afterRaise.hourly_wage, 220)
    XCTAssertEqual(afterRaise.effectiveTaxPercentage, 25)
    XCTAssertEqual(entry(on: "2026-11-30", in: result)?.effectiveTaxPercentage, 20)
  }

  func testTurningTaxOnIsCarriedPastEntriesThatOnlyKeptAnOldPercentageWithTaxOff() throws {
    let noTax = TestFixtures.wageSnapshot(
      id: "baseline", hourlyWage: 200, taxEnabled: false, taxPercentage: 0)
    let raise = TestFixtures.wageSnapshot(
      id: "raise", fromDate: "2027-01-01", hourlyWage: 220, taxEnabled: false, taxPercentage: 25)
    var settings = WageSnapshotEditorInput(from: noTax)
    settings.taxEnabled = true
    settings.taxPercentage = 30

    let writes = try WageChangePlanner.writes(
      for: .startingOn("2026-12-01"), settings: settings, in: [raise, noTax])
    let result = applying(writes, to: [raise, noTax])

    let afterRaise = try XCTUnwrap(entry(on: "2027-02-01", in: result))
    XCTAssertEqual(afterRaise.hourly_wage, 220)
    XCTAssertEqual(afterRaise.effectiveTaxPercentage, 30)
  }

  func testCarryForwardStopsAtTheFirstEntryThatChangedThatSectionOnPurpose() throws {
    let copy = TestFixtures.wageSnapshot(
      id: "copy", fromDate: "2027-01-01", hourlyWage: 220, taxEnabled: true, taxPercentage: 20)
    let newTaxCard = TestFixtures.wageSnapshot(
      id: "tax-card", fromDate: "2027-03-01", hourlyWage: 220, taxEnabled: true,
      taxPercentage: 35)
    let laterRaise = TestFixtures.wageSnapshot(
      id: "later", fromDate: "2027-05-01", hourlyWage: 240, taxEnabled: true, taxPercentage: 20)
    let snapshots = [laterRaise, newTaxCard, copy, baseline]
    var settings = WageSnapshotEditorInput(from: baseline)
    settings.taxPercentage = 25

    let writes = try WageChangePlanner.writes(
      for: .startingOn("2026-12-01"), settings: settings, in: snapshots)
    let result = applying(writes, to: snapshots)

    XCTAssertEqual(entry(on: "2027-01-15", in: result)?.effectiveTaxPercentage, 25)
    XCTAssertEqual(entry(on: "2027-03-15", in: result)?.effectiveTaxPercentage, 35)
    XCTAssertEqual(entry(on: "2027-05-15", in: result)?.effectiveTaxPercentage, 20)
  }

  func testCarryForwardTracksEachEditedSectionOnItsOwn() throws {
    let raise = TestFixtures.wageSnapshot(
      id: "raise", fromDate: "2027-01-01", hourlyWage: 250, taxEnabled: true, taxPercentage: 20)
    var settings = WageSnapshotEditorInput(from: baseline)
    settings.hourlyWage = 210
    settings.taxPercentage = 25

    let writes = try WageChangePlanner.writes(
      for: .startingOn("2026-12-01"), settings: settings, in: [raise, baseline])
    let result = applying(writes, to: [raise, baseline])

    let afterRaise = try XCTUnwrap(entry(on: "2027-01-15", in: result))
    XCTAssertEqual(afterRaise.hourly_wage, 250)
    XCTAssertEqual(afterRaise.effectiveTaxPercentage, 25)
  }

  func testCorrectingAnEntryCarriesTheFixIntoLaterCopiesOnly() throws {
    let copy = TestFixtures.wageSnapshot(
      id: "copy", fromDate: "2027-01-01", hourlyWage: 200, taxEnabled: true, taxPercentage: 30)
    let raise = TestFixtures.wageSnapshot(
      id: "raise", fromDate: "2027-03-01", hourlyWage: 250, taxEnabled: true, taxPercentage: 30)
    let snapshots = [raise, copy, baseline]
    var settings = WageSnapshotEditorInput(from: baseline)
    settings.hourlyWage = 205

    let writes = try WageChangePlanner.writes(
      for: .correcting(snapshotId: "baseline"), settings: settings, in: snapshots)
    let result = applying(writes, to: snapshots)

    XCTAssertEqual(result.count, 3)
    XCTAssertEqual(entry(on: "2026-06-01", in: result)?.hourly_wage, 205)
    XCTAssertEqual(entry(on: "2027-01-15", in: result)?.hourly_wage, 205)
    XCTAssertEqual(entry(on: "2027-01-15", in: result)?.effectiveTaxPercentage, 30)
    XCTAssertEqual(entry(on: "2027-03-15", in: result)?.hourly_wage, 250)
  }

  func testCorrectingTheBaselineKeepsItUndated() throws {
    var settings = WageSnapshotEditorInput(from: baseline)
    settings.fromDate = Date.fromISODateString("2026-05-01")
    settings.taxEnabled = false

    let writes = try WageChangePlanner.writes(
      for: .correcting(snapshotId: "baseline"), settings: settings, in: [baseline])
    let result = applying(writes, to: [baseline])

    XCTAssertEqual(result.count, 1)
    XCTAssertNil(result[0].from_date)
    XCTAssertEqual(entry(on: "2020-01-01", in: result)?.effectiveTaxEnabled, false)
  }

  func testCorrectingADatedEntryCanMoveItsStart() throws {
    let raise = TestFixtures.wageSnapshot(id: "raise", fromDate: "2027-01-01", hourlyWage: 250)
    var settings = WageSnapshotEditorInput(from: raise)
    settings.fromDate = Date.fromISODateString("2027-02-01")

    let writes = try WageChangePlanner.writes(
      for: .correcting(snapshotId: "raise"), settings: settings, in: [raise, baseline])
    let result = applying(writes, to: [raise, baseline])

    XCTAssertEqual(entry(on: "2027-01-15", in: result)?.hourly_wage, 200)
    XCTAssertEqual(entry(on: "2027-02-01", in: result)?.hourly_wage, 250)
  }

  func testMovingACorrectedEntryOntoAnotherEntrysDateFails() {
    let first = TestFixtures.wageSnapshot(id: "first", fromDate: "2027-01-01", hourlyWage: 220)
    let second = TestFixtures.wageSnapshot(id: "second", fromDate: "2027-03-01", hourlyWage: 240)
    var settings = WageSnapshotEditorInput(from: second)
    settings.fromDate = Date.fromISODateString("2027-01-01")

    XCTAssertThrowsError(
      try WageChangePlanner.writes(
        for: .correcting(snapshotId: "second"), settings: settings,
        in: [second, first, baseline])
    ) { error in
      XCTAssertEqual(error as? WageChangePlanError, .dateTaken)
    }
  }

  func testNothingIsWrittenWhenNoSettingDiffers() throws {
    let raise = TestFixtures.wageSnapshot(id: "raise", fromDate: "2027-01-01", hourlyWage: 250)

    let change = try WageChangePlanner.writes(
      for: .startingOn("2026-12-01"), settings: WageSnapshotEditorInput(from: baseline),
      in: [raise, baseline])
    let correction = try WageChangePlanner.writes(
      for: .correcting(snapshotId: "raise"), settings: WageSnapshotEditorInput(from: raise),
      in: [raise, baseline])

    XCTAssertTrue(change.isEmpty)
    XCTAssertTrue(correction.isEmpty)
  }

  func testTaxChangeKeepsTheSavedTariffWageAndSupplements() throws {
    let tariffBaseline = WageSnapshot(
      id: "tariff", user_id: "user-1", from_date: nil, hourly_wage: 184.12, wage_level: 1,
      tariff_type_id: "hk_retail",
      supplements: SupplementRulesSnapshot(rules: [
        SupplementRule(days: [1, 2, 3, 4, 5], from: "18:00", to: "21:00", rate: 11.25)
      ]), tax_enabled: false, tax_percentage: 20, break_enabled: false,
      break_method: "proportional", break_threshold_hours: 5.5, break_deduction_minutes: 30,
      created_at: nil)
    var settings = WageSnapshotEditorInput(from: tariffBaseline)
    settings.taxEnabled = true

    let writes = try WageChangePlanner.writes(
      for: .startingOn("2026-12-01"), settings: settings, in: [tariffBaseline])
    let result = applying(writes, to: [tariffBaseline])

    let december = try XCTUnwrap(entry(on: "2026-12-01", in: result))
    XCTAssertTrue(december.effectiveTaxEnabled)
    XCTAssertEqual(december.hourly_wage, 184.12)
    XCTAssertEqual(december.wage_level, 1)
    XCTAssertEqual(december.tariff_type_id, "hk_retail")
    XCTAssertEqual(december.supplements, tariffBaseline.supplements)
  }

  func testALaterEntryWithItsOwnTaxBeforeTheFirstPayoutOverridesATaxChange() {
    let schedule = PayoutSchedule(
      periods: .always(.calendarMonth), payrollDay: 15, paydayHistory: [])
    let ownTax = TestFixtures.wageSnapshot(
      id: "own-tax", fromDate: "2026-12-01", hourlyWage: 250, taxEnabled: true, taxPercentage: 30)
    let sameTax = TestFixtures.wageSnapshot(
      id: "same-tax", fromDate: "2026-12-01", hourlyWage: 250, taxEnabled: true, taxPercentage: 20)
    var settings = WageSnapshotEditorInput(from: baseline)
    settings.taxPercentage = 25

    func override(_ snapshots: [WageSnapshot], from date: String) -> String? {
      WageChangePlanner.laterTaxOverride(
        of: settings, startingOn: date, schedule: schedule, in: snapshots)?.start
    }

    XCTAssertEqual(override([ownTax, baseline], from: "2026-11-16"), "2026-12-01")
    XCTAssertNil(
      override([sameTax, baseline], from: "2026-11-16"),
      "An entry with the replaced tax takes the change too")
    XCTAssertNil(
      override([ownTax, baseline], from: "2026-12-16"),
      "The entry starts before the change, so it is the one being replaced")
  }

  private func entry(on date: String, in snapshots: [WageSnapshot]) -> WageSnapshot? {
    SnapshotsService.snapshotForDate(date, from: snapshots)
  }

  private func applying(_ writes: [WageSnapshotWrite], to snapshots: [WageSnapshot])
    -> [WageSnapshot]
  {
    var result = snapshots
    for write in writes {
      switch write {
      case .create(let input):
        result.append(snapshot(id: "created-\(result.count)", input))
      case .update(let id, let input):
        guard let index = result.firstIndex(where: { $0.id == id }) else {
          XCTFail("Update for a missing entry \(id)")
          continue
        }
        result[index] = snapshot(id: id, input)
      }
    }
    return result
  }

  private func snapshot(id: String, _ input: WageSnapshotEditorInput) -> WageSnapshot {
    WageSnapshot(
      id: id, user_id: "user-1", from_date: input.fromDate?.toISODateString(),
      hourly_wage: input.hourlyWage, wage_level: input.wageLevel,
      tariff_type_id: input.tariffTypeId, supplements: input.supplements,
      overtime: input.overtime, tax_enabled: input.taxEnabled,
      tax_percentage: input.taxPercentage, break_enabled: input.breakEnabled,
      break_method: input.breakMethod.rawValue,
      break_threshold_hours: input.breakThresholdHours,
      break_deduction_minutes: input.breakDeductionMinutes, created_at: nil)
  }
}
