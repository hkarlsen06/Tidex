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
      break_deduction_minutes: input.breakDeductionMinutes,
      break_offset_minutes: input.savedBreakOffsetMinutes,
      wage_addition: input.savedWageAddition, created_at: nil)
  }
}

// MARK: - Supplements on top of an agreement and breaks at a set time

extension WageChangePlannerTests {
  func testALocalRuleAddedToOneEntryReachesALaterEntryWithANewerAgreement() throws {
    let first = agreementEntry(id: "first", rules: [agreementRule(40)])
    let later = agreementEntry(id: "later", fromDate: "2027-01-01", rules: [agreementRule(45)])
    var settings = WageSnapshotEditorInput(from: first)
    settings.supplements = SupplementRulesSnapshot(rules: [agreementRule(40), nightRule()])

    let writes = try WageChangePlanner.writes(
      for: .correcting(snapshotId: "first"), settings: settings, in: [first, later])
    let result = applying(writes, to: [first, later])

    XCTAssertEqual(
      entry(on: "2026-12-01", in: result)?.supplements.rules, [agreementRule(40), nightRule()])
    XCTAssertEqual(
      entry(on: "2027-01-15", in: result)?.supplements.rules, [agreementRule(45), nightRule()])
  }

  func testAnEntryWhoseLocalRulesDifferKeepsThem() throws {
    let first = agreementEntry(id: "first", rules: [agreementRule(40)])
    let later = agreementEntry(
      id: "later", fromDate: "2027-01-01", rules: [agreementRule(45), nightRule(rate: 25)])
    var settings = WageSnapshotEditorInput(from: first)
    settings.supplements = SupplementRulesSnapshot(rules: [agreementRule(40), nightRule()])

    let writes = try WageChangePlanner.writes(
      for: .correcting(snapshotId: "first"), settings: settings, in: [first, later])
    let result = applying(writes, to: [first, later])

    XCTAssertEqual(
      entry(on: "2026-12-01", in: result)?.supplements.rules, [agreementRule(40), nightRule()])
    XCTAssertEqual(
      entry(on: "2027-01-15", in: result)?.supplements.rules,
      [agreementRule(45), nightRule(rate: 25)])
  }

  func testAnAgreementUpdateDoesNotTouchTheLocalRules() throws {
    let first = agreementEntry(id: "first", rules: [agreementRule(40), nightRule()])
    var settings = WageSnapshotEditorInput(from: first)
    settings.supplements = SupplementRulesSnapshot(rules: [agreementRule(45), nightRule()])

    let writes = try WageChangePlanner.writes(
      for: .correcting(snapshotId: "first"), settings: settings, in: [first])

    guard case .update(_, let written) = try XCTUnwrap(writes.first) else {
      return XCTFail("Expected an update")
    }
    XCTAssertEqual(written.supplements.rules, [agreementRule(45), nightRule()])
  }

  // MARK: Break at a set time

  func testTheOffsetIsComparedAndCopiedWithTheBreakSettings() throws {
    let fixed = TestFixtures.wageSnapshot(
      id: "fixed", fromDate: "2027-02-01", breakMethod: "fixed_offset", breakOffsetMinutes: 90)
    var settings = WageSnapshotEditorInput(from: fixed)
    settings.breakOffsetMinutes = 150

    XCTAssertEqual(
      settings.sectionsDiffering(from: WageSnapshotEditorInput(from: fixed)), [.breaks])
    let writes = try WageChangePlanner.writes(
      for: .correcting(snapshotId: "fixed"), settings: settings, in: [baseline, fixed])
    let result = applying(writes, to: [baseline, fixed])
    XCTAssertEqual(entry(on: "2027-02-15", in: result)?.break_offset_minutes, 150)
  }

  func testAnOffsetThatAnotherMethodDoesNotSaveIsNotAChange() {
    var settings = WageSnapshotEditorInput(from: baseline)
    settings.breakOffsetMinutes = 150

    XCTAssertTrue(settings.sectionsDiffering(from: WageSnapshotEditorInput(from: baseline)).isEmpty)
  }

  private func agreementRule(_ rate: Double) -> SupplementRule {
    SupplementRule(days: [6], from: "00:00", to: "24:00", rate: rate)
  }

  private func nightRule(rate: Double = 20) -> SupplementRule {
    SupplementRule(days: [1, 2, 3, 4, 5], from: "22:00", to: "24:00", rate: rate, origin: .local)
  }

  private func agreementEntry(id: String, fromDate: String? = nil, rules: [SupplementRule])
    -> WageSnapshot
  {
    TestFixtures.agreementWageSnapshot(id: id, fromDate: fromDate, supplements: rules)
  }
}

// MARK: - Who owns an agreement entry's overtime

extension WageChangePlannerTests {
  private var agreementOvertime: OvertimeConfig {
    OvertimeConfig(
      enabled: true, weeklyThresholdHours: 40, dailyThresholdHours: 9,
      rules: OvertimeConfig.seededDefaults.rules)
  }

  private func overtimeEntry(id: String, fromDate: String? = nil, follows: Bool?) -> WageSnapshot {
    TestFixtures.agreementWageSnapshot(
      id: id, fromDate: fromDate, supplements: [],
      overtime: agreementOvertime.markingAgreement(follows))
  }

  func testAnExplicitUpdateFromTheAgreementWritesTheMarkerEvenWhenTheValuesMatch() throws {
    for stored in [false, nil] as [Bool?] {
      let entry = overtimeEntry(id: "entry", follows: stored)
      var settings = WageSnapshotEditorInput(from: entry)
      settings.overtime = agreementOvertime.markingAgreement(true)

      let writes = try WageChangePlanner.writes(
        for: .correcting(snapshotId: "entry"), settings: settings, in: [entry])

      guard case .update(_, let written)? = writes.first else {
        return XCTFail(
          "The marker change was dropped for a stored marker of \(String(describing: stored))")
      }
      XCTAssertEqual(written.overtime, agreementOvertime.markingAgreement(true))
    }
  }

  func testSwitchingAnAgreementToCustomPayDropsTheMarkerAndKeepsTheDailyLimit() throws {
    let entry = overtimeEntry(id: "entry", follows: true)
    var draft = WageEditorDraft(source: entry, canUseTariff: true)
    draft.usePreset = false

    let writes = try WageChangePlanner.writes(
      for: .correcting(snapshotId: "entry"), settings: draft.input(fromDate: nil), in: [entry])

    guard case .update(_, let written)? = writes.first else { return XCTFail("Nothing written") }
    XCTAssertNil(written.tariffTypeId)
    XCTAssertEqual(written.overtime, agreementOvertime.markingAgreement(nil))
    XCTAssertEqual(written.overtime.dailyThresholdHours, 9)
  }

  func testUntouchedOvertimeIsNeitherWrittenNorCarriedForward() throws {
    for stored in [true, false, nil] as [Bool?] {
      let first = overtimeEntry(id: "first", follows: stored)
      let later = overtimeEntry(id: "later", fromDate: "2027-01-01", follows: stored)
      var draft = WageEditorDraft(source: first, canUseTariff: true)
      XCTAssertEqual(
        try WageChangePlanner.writes(
          for: .correcting(snapshotId: "first"), settings: draft.input(fromDate: nil),
          in: [first, later]),
        [])

      draft.taxEnabled = true
      draft.taxPercentage = 30
      let writes = try WageChangePlanner.writes(
        for: .correcting(snapshotId: "first"), settings: draft.input(fromDate: nil),
        in: [first, later])
      let result = applying(writes, to: [first, later])
      XCTAssertEqual(result.map(\.overtime), [first.overtime, later.overtime])
      XCTAssertEqual(writes.count, 2, "The tax change still reaches the later entry")
    }
  }

  func testAChangeOfOwnerReachesLaterEntriesWithTheOldOwnerOrNone() throws {
    let first = overtimeEntry(id: "first", follows: false)
    let same = overtimeEntry(id: "same", fromDate: "2027-01-01", follows: false)
    // An older build saved this one without its owner.
    let unmarked = overtimeEntry(id: "unmarked", fromDate: "2027-02-01", follows: nil)
    var settings = WageSnapshotEditorInput(from: first)
    settings.overtime = agreementOvertime.markingAgreement(true)

    let writes = try WageChangePlanner.writes(
      for: .correcting(snapshotId: "first"), settings: settings, in: [first, same, unmarked])
    let result = applying(writes, to: [first, same, unmarked])

    XCTAssertEqual(result.map(\.overtime.followsAgreement), [true, true, true])
  }

  func testAChangeOfOwnerStopsAtALaterEntryWithAnotherOwner() throws {
    let first = overtimeEntry(id: "first", follows: false)
    let other = overtimeEntry(id: "other", fromDate: "2027-01-01", follows: true)
    let after = overtimeEntry(id: "after", fromDate: "2027-02-01", follows: false)
    var settings = WageSnapshotEditorInput(from: first)
    settings.overtime = agreementOvertime.markingAgreement(true)

    let writes = try WageChangePlanner.writes(
      for: .correcting(snapshotId: "first"), settings: settings, in: [first, other, after])
    let result = applying(writes, to: [first, other, after])

    XCTAssertEqual(writes.count, 1)
    XCTAssertEqual(result.map(\.overtime.followsAgreement), [true, true, false])
  }

  func testAnOvertimeEditReachesALaterEntryAnOlderBuildSavedWithoutItsOwner() throws {
    let first = overtimeEntry(id: "first", follows: true)
    let unmarked = overtimeEntry(id: "unmarked", fromDate: "2027-01-01", follows: nil)
    var settings = WageSnapshotEditorInput(from: first)
    settings.overtime = OvertimeConfig(
      enabled: true, weeklyThresholdHours: 37.5, dailyThresholdHours: 9,
      rules: OvertimeConfig.seededDefaults.rules, followsAgreement: false)

    let writes = try WageChangePlanner.writes(
      for: .correcting(snapshotId: "first"), settings: settings, in: [first, unmarked])
    let result = applying(writes, to: [first, unmarked])

    XCTAssertEqual(result[1].overtime, settings.overtime)
  }

  func testOvertimeCarriedToALaterCustomPayEntryKeepsItsDailyLimitWithoutAnOwner() throws {
    let first = overtimeEntry(id: "first", follows: false)
    let custom = TestFixtures.wageSnapshot(
      id: "custom", fromDate: "2027-01-01", overtime: agreementOvertime)
    var settings = WageSnapshotEditorInput(from: first)
    settings.overtime = agreementOvertime.markingAgreement(true)

    let writes = try WageChangePlanner.writes(
      for: .correcting(snapshotId: "first"), settings: settings, in: [first, custom])
    let result = applying(writes, to: [first, custom])

    // The server would drop the daily limit from custom pay marked as the agreement's.
    XCTAssertEqual(result[1].overtime, agreementOvertime)
  }
}

final class WageEditorDraftTests: XCTestCase {
  private let agreement = SupplementRule(days: [6], from: "00:00", to: "24:00", rate: 40)
  private let local = SupplementRule(
    days: [1, 2, 3, 4, 5], from: "00:00", to: "06:00", rate: 110, origin: .local)

  private func version(_ rules: [SupplementRule]) -> TariffVersion {
    TariffVersion(
      id: "version", tariff_type_id: "hotel", effective_date: "2026-01-01", name: nil,
      rates: ["3": 220, "4": 240], supplements: SupplementRulesSnapshot(rules: rules),
      overtime: nil)
  }

  func testANewPayGradeAndAgreementVersionKeepTheLocalRules() {
    let entry = TestFixtures.agreementWageSnapshot(supplements: [agreement, local])
    var draft = WageEditorDraft(source: entry, canUseTariff: true)
    draft.usesSavedTariffRates = false
    draft.wageLevel = 4
    let newer = SupplementRule(days: [6], from: "00:00", to: "24:00", rate: 45)
    draft.tariffVersion = version([newer])

    XCTAssertEqual(draft.input(fromDate: nil).supplements.rules, [newer, local])
  }

  func testALocalRuleAddedOnAnAgreementSavesAfterTheAgreementsRulesWithItsTag() {
    let entry = TestFixtures.agreementWageSnapshot(supplements: [agreement])
    var draft = WageEditorDraft(source: entry, canUseTariff: true)
    draft.supplements.append(
      OnboardingSupplementRule(
        days: [1], fromTime: "18:00", toTime: "21:00", type: .fixed, value: 22
      ).markedLocal())

    let saved = draft.input(fromDate: nil).supplements.rules
    XCTAssertEqual(saved.first, agreement)
    XCTAssertEqual(saved.last?.rate, 22)
    XCTAssertEqual(saved.last?.origin, .local)
  }

  func testUntouchedLocalRulesSaveExactlyAsStored() {
    let stored = SupplementRule(
      days: [1, 2], from: "00:00", to: "06:00", rate: 110, stackingGroup: "agreement-group",
      origin: .local)
    let entry = TestFixtures.agreementWageSnapshot(supplements: [agreement, stored])
    let draft = WageEditorDraft(source: entry, canUseTariff: true)

    XCTAssertEqual(draft.input(fromDate: nil).supplements.rules, [agreement, stored])
  }

  func testCustomPayChangedToAnAgreementCarriesOnlyTheRulesTaggedLocal() {
    let custom = SupplementRule(days: [6], from: "00:00", to: "24:00", rate: 30)
    let entry = TestFixtures.wageSnapshot(supplements: [custom, local])
    var draft = WageEditorDraft(source: entry, canUseTariff: true)
    draft.usePreset = true
    draft.usesSavedTariffRates = false
    draft.wageLevel = 3
    draft.tariffVersion = version([agreement])

    XCTAssertEqual(draft.input(fromDate: nil).supplements.rules, [agreement, local])
  }

  func testAnAgreementChangedToCustomPayKeepsEveryRuleAndTheLocalTag() {
    let entry = TestFixtures.agreementWageSnapshot(supplements: [agreement, local])
    var draft = WageEditorDraft(source: entry, canUseTariff: true)
    draft.usePreset = false

    let saved = draft.input(fromDate: nil).supplements.rules
    XCTAssertEqual(saved.count, 2)
    XCTAssertEqual(saved.last?.rate, 110)
    XCTAssertEqual(saved.last?.origin, .local)
  }

  func testPickingTheFixedTimeBreakWithNoSavedOffsetStartsAtTwoHours() {
    var draft = WageEditorDraft(source: TestFixtures.wageSnapshot(), canUseTariff: false)
    draft.breakMethod = .fixedOffset

    XCTAssertEqual(draft.input(fromDate: nil).breakOffsetMinutes, 120)
  }

  func testTheOffsetIsSavedOnlyWithTheFixedTimeBreak() {
    let entry = TestFixtures.wageSnapshot(breakMethod: "fixed_offset", breakOffsetMinutes: 90)
    var draft = WageEditorDraft(source: entry, canUseTariff: false)
    XCTAssertEqual(draft.input(fromDate: nil).savedBreakOffsetMinutes, 90)

    draft.breakMethod = .endOfShift
    XCTAssertNil(draft.input(fromDate: nil).savedBreakOffsetMinutes)
  }

  func testTurningBreaksOffKeepsTheOffsetTheServerRequiresWithTheMethod() {
    let entry = TestFixtures.wageSnapshot(breakMethod: "fixed_offset", breakOffsetMinutes: 90)
    var draft = WageEditorDraft(source: entry, canUseTariff: false)
    draft.breakEnabled = false

    let input = draft.input(fromDate: nil)
    XCTAssertEqual(input.breakMethod, .fixedOffset)
    XCTAssertEqual(input.savedBreakOffsetMinutes, 90)
  }

  // MARK: - Agreement overtime marker

  private var agreementOvertime: OvertimeConfig {
    OvertimeConfig(
      enabled: true, weeklyThresholdHours: 40, dailyThresholdHours: 9,
      rules: OvertimeConfig.seededDefaults.rules)
  }

  private func agreementDraft(
    storedFollows: Bool?, loaded: Bool = true
  ) -> WageEditorDraft {
    let entry = TestFixtures.agreementWageSnapshot(
      supplements: [], overtime: agreementOvertime.markingAgreement(storedFollows))
    var draft = WageEditorDraft(source: entry, canUseTariff: true)
    if loaded {
      draft.tariffVersion = TariffVersion(
        id: "version", tariff_type_id: "hotel", effective_date: "2026-01-01", name: nil,
        rates: ["3": 220], supplements: SupplementRulesSnapshot(rules: []),
        overtime: agreementOvertime)
    }
    return draft
  }

  func testUntouchedAgreementOvertimeKeepsItsStoredMarker() {
    for stored in [nil, true, false] as [Bool?] {
      let draft = agreementDraft(storedFollows: stored)
      XCTAssertEqual(draft.input(fromDate: nil).overtime.followsAgreement, stored)
    }
  }

  func testEditedAgreementOvertimeIsMarkedFalse() {
    var draft = agreementDraft(storedFollows: true)
    draft.overtimeThresholdHours = 37.5
    XCTAssertEqual(draft.input(fromDate: nil).overtime.followsAgreement, false)
  }

  /// An agreement entry saved with overtime off gets the agreement's overtime when the user turns
  /// it on, not a generic 40-hour rate.
  func testTurningOvertimeOnOnAnAgreementStartsFromTheAgreement() {
    var draft = WageEditorDraft(
      source: TestFixtures.agreementWageSnapshot(supplements: [], overtime: .disabled),
      canUseTariff: true)
    draft.tariffVersion = agreementDraft(storedFollows: nil).tariffVersion
    draft.setOvertimeEnabled(true)
    XCTAssertEqual(draft.input(fromDate: nil).overtime, agreementOvertime.markingAgreement(true))
  }

  func testTurningOffTheDailyLimitOnAnAgreementIsMarkedFalse() {
    var draft = agreementDraft(storedFollows: true)
    draft.countsOvertimePerDay = false
    XCTAssertEqual(draft.input(fromDate: nil).overtime.followsAgreement, false)
  }

  func testAnEditWithNoAgreementVersionLoadedIsMarkedFalse() {
    var draft = agreementDraft(storedFollows: nil, loaded: false)
    draft.overtimeThresholdHours = 37.5
    XCTAssertEqual(draft.input(fromDate: nil).overtime.followsAgreement, false)
  }

  func testUpdatingFromTheAgreementAfterAnEditIsMarkedTrue() {
    var draft = agreementDraft(storedFollows: false)
    draft.overtimeThresholdHours = 37.5
    draft.applyTariffOvertimeDefault(force: true)
    XCTAssertEqual(draft.input(fromDate: nil).overtime, agreementOvertime.markingAgreement(true))
  }

  func testCustomPayCarriesNoMarker() throws {
    var draft = agreementDraft(storedFollows: true)
    draft.usePreset = false
    XCTAssertNil(draft.input(fromDate: nil).overtime.followsAgreement)
    draft.overtimeThresholdHours = 37.5
    let overtime = draft.input(fromDate: nil).overtime
    XCTAssertNil(overtime.followsAgreement)
    let json = try JSONEncoder().encode(overtime)
    XCTAssertFalse(try XCTUnwrap(String(data: json, encoding: .utf8)).contains("followsAgreement"))
  }

  func testTheMarkerSurvivesAnEncodeAndDecode() throws {
    let marked = agreementOvertime.markingAgreement(false)
    let decoded = try JSONDecoder().decode(
      OvertimeConfig.self, from: JSONEncoder().encode(marked))
    XCTAssertEqual(decoded, marked)
  }

  // MARK: - Daily overtime limit

  private func entryWithDailyLimit() -> WageSnapshot {
    TestFixtures.wageSnapshot(
      overtime: OvertimeConfig(
        enabled: true, weeklyThresholdHours: 40, dailyThresholdHours: 9,
        rules: OvertimeConfig.seededDefaults.rules))
  }

  func testAnAgreementsDailyLimitSurvivesEditingTheWeeklyLimit() {
    let entry = entryWithDailyLimit()
    var draft = WageEditorDraft(source: entry, canUseTariff: false)
    draft.overtimeThresholdHours = 37.5

    let saved = draft.input(fromDate: nil).overtime
    XCTAssertEqual(saved.weeklyThresholdHours, 37.5)
    XCTAssertEqual(saved.dailyThresholdHours, 9)
  }

  func testAnAgreementsDailyLimitSurvivesEditingARate() {
    let entry = entryWithDailyLimit()
    var draft = WageEditorDraft(source: entry, canUseTariff: false)
    draft.overtimeRules[0].percent = 75

    let saved = draft.input(fromDate: nil).overtime
    XCTAssertEqual(saved.rules.first?.percent, 75)
    XCTAssertEqual(saved.dailyThresholdHours, 9)
  }

  func testChangingTheDailyLimitMarksTheOvertimeSectionChanged() {
    let entry = entryWithDailyLimit()
    var draft = WageEditorDraft(source: entry, canUseTariff: false)
    draft.overtimeDailyThresholdHours = 8

    let input = draft.input(fromDate: nil)
    XCTAssertEqual(input.overtime.dailyThresholdHours, 8)
    XCTAssertTrue(
      input.sectionsDiffering(from: WageSnapshotEditorInput(from: entry)).contains(.overtime))
  }

  func testTurningTheDailyLimitOffSavesNoDailyLimit() {
    let entry = entryWithDailyLimit()
    var draft = WageEditorDraft(source: entry, canUseTariff: false)
    draft.countsOvertimePerDay = false

    let input = draft.input(fromDate: nil)
    XCTAssertNil(input.overtime.dailyThresholdHours)
    XCTAssertTrue(
      input.sectionsDiffering(from: WageSnapshotEditorInput(from: entry)).contains(.overtime))

    draft.countsOvertimePerDay = true
    XCTAssertEqual(draft.overtimeDailyThresholdHours, 9)
  }

  func testAnUntouchedDailyLimitIsNotAChange() {
    let entry = entryWithDailyLimit()
    let draft = WageEditorDraft(source: entry, canUseTariff: false)

    XCTAssertFalse(
      draft.input(fromDate: nil).sectionsDiffering(from: WageSnapshotEditorInput(from: entry))
        .contains(.overtime))
  }

  func testADailyLimitOutsideOneToTwentyFourHoursBlocksSaving() {
    var draft = WageEditorDraft(source: entryWithDailyLimit(), canUseTariff: false)
    XCTAssertTrue(draft.canSave)
    let outsideTheRange: [Double] = [0, 0.5, 24.5, .nan]
    for hours in outsideTheRange {
      draft.overtimeDailyThresholdHours = hours
      XCTAssertFalse(draft.canSave, "\(hours) hours a day should not save")
    }
    draft.overtimeDailyThresholdHours = 24
    XCTAssertTrue(draft.canSave)
  }

  // MARK: - First day of the daily limit

  private func entryWithDailyLimitFrom() -> WageSnapshot {
    TestFixtures.wageSnapshot(
      overtime: OvertimeConfig(
        enabled: true, weeklyThresholdHours: 40, dailyThresholdHours: 9,
        dailyThresholdFrom: "2027-01-01", rules: OvertimeConfig.seededDefaults.rules))
  }

  func testTheDailyLimitStartDateSurvivesEditingAnotherOvertimeField() {
    var draft = WageEditorDraft(source: entryWithDailyLimitFrom(), canUseTariff: false)
    draft.overtimeThresholdHours = 37.5

    let saved = draft.input(fromDate: nil).overtime
    XCTAssertEqual(saved.weeklyThresholdHours, 37.5)
    XCTAssertEqual(saved.dailyThresholdFrom, "2027-01-01")
  }

  func testTheDailyLimitStartDateIsDroppedWithTheLimitAndRestoredWithIt() {
    var draft = WageEditorDraft(source: entryWithDailyLimitFrom(), canUseTariff: false)
    draft.countsOvertimePerDay = false
    XCTAssertNil(draft.input(fromDate: nil).overtime.dailyThresholdFrom)

    draft.countsOvertimePerDay = true
    XCTAssertEqual(draft.input(fromDate: nil).overtime.dailyThresholdFrom, "2027-01-01")
  }

  func testADailyLimitOfOtherHoursCountsOnEveryDay() {
    var draft = WageEditorDraft(source: entryWithDailyLimitFrom(), canUseTariff: false)
    draft.overtimeDailyThresholdHours = 8
    XCTAssertNil(draft.input(fromDate: nil).overtime.dailyThresholdFrom)

    draft.overtimeDailyThresholdHours = 9
    XCTAssertEqual(draft.input(fromDate: nil).overtime.dailyThresholdFrom, "2027-01-01")
  }

  func testAnUntouchedDailyLimitStartDateSavesAsStored() {
    let entry = entryWithDailyLimitFrom()
    let draft = WageEditorDraft(source: entry, canUseTariff: false)
    XCTAssertEqual(draft.input(fromDate: nil).overtime, entry.overtime)
  }
}

// MARK: - Own wage on an agreement

extension WageEditorDraftTests {
  /// 18,50 above level 3's table rate of 220.
  private func entryAboveTheTable() -> WageSnapshot {
    TestFixtures.agreementWageSnapshot(
      supplements: [agreement], hourlyWage: 238.5, wageAddition: 18.5)
  }

  func testASavedEntryKeepsItsWageAndAdditionUntilEdited() {
    let draft = WageEditorDraft(source: entryAboveTheTable(), canUseTariff: true)

    XCTAssertEqual(draft.tableRate, 220)
    XCTAssertEqual(draft.hourlyWage, 238.5)
    XCTAssertEqual(draft.input(fromDate: nil).savedWageAddition, 18.5)
  }

  func testANewLevelMovesTheWageByTheTableAndKeepsTheAddition() {
    var draft = WageEditorDraft(source: entryAboveTheTable(), canUseTariff: true)
    draft.tariffVersion = version([agreement])
    draft.usesSavedTariffRates = false
    draft.wageLevel = 4

    let input = draft.input(fromDate: nil)
    XCTAssertEqual(input.hourlyWage, 258.5)
    XCTAssertEqual(input.savedWageAddition, 18.5)
  }

  func testATypedWageBelowTheTableSavesANegativeAddition() {
    var draft = WageEditorDraft(source: entryAboveTheTable(), canUseTariff: true)
    draft.setAgreementWage(210)

    let input = draft.input(fromDate: nil)
    XCTAssertEqual(input.hourlyWage, 210)
    XCTAssertEqual(input.savedWageAddition, -10)
  }

  func testTheTableRateSavesNoAddition() {
    var draft = WageEditorDraft(source: entryAboveTheTable(), canUseTariff: true)
    draft.resetWageAddition()

    let input = draft.input(fromDate: nil)
    XCTAssertEqual(input.hourlyWage, 220)
    XCTAssertNil(input.savedWageAddition)
  }

  func testAnEntrySavedBeforeAdditionsKeepsItsWageUntilALevelIsPicked() {
    let entry = TestFixtures.agreementWageSnapshot(supplements: [agreement], hourlyWage: 231)
    var draft = WageEditorDraft(source: entry, canUseTariff: true)
    XCTAssertEqual(draft.hourlyWage, 231)
    XCTAssertNil(draft.input(fromDate: nil).savedWageAddition)

    draft.tariffVersion = version([agreement])
    draft.usesSavedTariffRates = false
    XCTAssertEqual(draft.hourlyWage, 220)
  }

  func testCustomPaySavesNoAddition() {
    var draft = WageEditorDraft(source: entryAboveTheTable(), canUseTariff: true)
    draft.usePreset = false

    let input = draft.input(fromDate: nil)
    XCTAssertEqual(input.hourlyWage, 238.5)
    XCTAssertNil(input.savedWageAddition)
  }

  /// The catalogue's agriculture rates start on 22 December 2026. An entry saved for a date before
  /// that has no version for its date, and still opens and saves with the wage and rules it had.
  func testAnAgreementEntryDatedBeforeTheFirstVersionKeepsItsSavedWageAndRules() throws {
    let weekend = SupplementRule(days: [6, 7], from: "00:00", to: "24:00", rate: 45.7)
    let entry = TestFixtures.agreementWageSnapshot(
      id: "farm", fromDate: "2026-11-20", supplements: [weekend], overtime: agreementOvertime,
      hourlyWage: 182.8)
    let december = TariffVersion(
      id: "version", tariff_type_id: "hotel", effective_date: "2026-12-22", name: nil,
      rates: ["3": 193.3], supplements: SupplementRulesSnapshot(rules: []),
      overtime: agreementOvertime)
    XCTAssertNil(TariffVersionService.applicableVersion(in: [december], on: "2026-11-20"))

    var draft = WageEditorDraft(source: entry, canUseTariff: true)
    XCTAssertTrue(draft.canSave)
    XCTAssertEqual(draft.tableRate, 182.8)
    draft.taxEnabled = true

    let input = draft.input(fromDate: Date.fromISODateString("2026-11-20"))
    XCTAssertEqual(input.hourlyWage, 182.8)
    XCTAssertEqual(input.wageLevel, 3)
    XCTAssertEqual(input.tariffTypeId, "hotel")
    XCTAssertEqual(input.supplements, entry.supplements)
    XCTAssertEqual(input.overtime, agreementOvertime)
    XCTAssertTrue(input.taxEnabled)
    // The planner accepts the edit as a correction of the same entry.
    let writes = try WageChangePlanner.writes(
      for: .correcting(snapshotId: "farm"), settings: input, in: [entry])
    XCTAssertEqual(writes.count, 1)
  }
  // swiftlint:disable:next file_length
}
