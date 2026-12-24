import Foundation

// MARK: - Editor Input Model

/// `supplements` holds the rules without `origin`. `localSupplements` holds the ones the user
/// added on top of an agreement.
enum WageSnapshotEditorSection: Hashable, CaseIterable {
  case wage, supplements, localSupplements, overtime, tax, breaks

  /// Where a new change made on `from` starts by default. Tax is never back-dated onto a payout
  /// already received.
  static func newChangeDate(for sections: Set<Self>, from: Date, schedule: PayoutSchedule) -> Date {
    guard sections.contains(.tax) else { return from }
    return Date.fromISODateString(schedule.taxChangeStart(today: from.toISODateString())) ?? from
  }
}

/// Input data for creating/updating a wage snapshot
struct WageSnapshotEditorInput: Equatable {
  var fromDate: Date?
  var hourlyWage: Double
  var wageLevel: Int?
  var supplements: SupplementRulesSnapshot
  var overtime: OvertimeConfig
  var taxEnabled: Bool
  var taxPercentage: Double
  var breakEnabled: Bool
  var breakMethod: BreakMethod
  var breakThresholdHours: Double
  var breakDeductionMinutes: Int
  /// For a `.fixedOffset` break, minutes after the shift starts when the break begins.
  var breakOffsetMinutes: Int?
  /// Tariff type ID when using tariff rates (e.g., "hk_retail")
  var tariffTypeId: String?
  /// On an agreement, how much `hourlyWage` differs from the table rate of the level.
  var wageAddition: Double?

  /// The offset to store. Only a fixed break has one, so another method saves none. It stays
  /// while breaks are off, because the server requires it with the method.
  var savedBreakOffsetMinutes: Int? {
    breakMethod == .fixedOffset ? breakOffsetMinutes : nil
  }

  /// The addition to store. Only an agreement entry has one, and the table rate stores none.
  var savedWageAddition: Double? {
    guard wageLevel != nil, tariffTypeId != nil, let wageAddition else { return nil }
    let rounded = (wageAddition * 100).rounded() / 100
    return rounded == 0 ? nil : rounded
  }

  init(effectiveDate: Date, snapshots: [WageSnapshot]) {
    self.init(
      prefillFrom: SnapshotsService.snapshotForDate(
        effectiveDate.toISODateString(), from: snapshots
      ))
    fromDate = effectiveDate
  }

  /// When a new change moves to another period, carry forward that period's
  /// settings while retaining the fields the user has deliberately changed.
  func rebasingUneditedSettings(from previous: WageSnapshot, onto next: WageSnapshot) -> Self {
    rebasingSettings(onto: next, keeping: editedSections(since: Self(from: previous)))
  }

  /// The sections that no longer have `original`'s settings.
  func editedSections(since original: Self) -> Set<WageSnapshotEditorSection> {
    Set(
      WageSnapshotEditorSection.allCases.filter { section in
        !(hasSameSettings(as: original, in: section)
          || section == .supplements
            // A custom job's editor shows copied agreement rules with the user's combinations.
            && supplements.rules.agreementRules
              == original.supplements.rules.agreementRules.withUserCombinations())
      })
  }

  /// `next`'s settings in every section but the `kept` ones, which are the user's.
  func rebasingSettings(onto next: WageSnapshot, keeping kept: Set<WageSnapshotEditorSection>)
    -> Self
  {
    let replacement = Self(from: next)
    var result = self
    for section in WageSnapshotEditorSection.allCases where !kept.contains(section) {
      result.copySettings(in: section, from: replacement)
    }
    return result
  }

  func hasSameSettings(as other: Self, in section: WageSnapshotEditorSection) -> Bool {
    switch section {
    case .wage:
      hourlyWage == other.hourlyWage && wageLevel == other.wageLevel
        && tariffTypeId == other.tariffTypeId && savedWageAddition == other.savedWageAddition
    case .supplements:
      supplements.rules.agreementRules == other.supplements.rules.agreementRules
    case .localSupplements:
      supplements.rules.localRules == other.supplements.rules.localRules
    case .overtime:
      // Who owns the rule is state too, so a marker change counts. Custom pay has no marker.
      overtime.markingAgreement(nil) == other.overtime.markingAgreement(nil)
        && (tariffTypeId == nil || other.tariffTypeId == nil
          || overtime.followsAgreement == other.overtime.followsAgreement)
    case .tax:
      taxEnabled == other.taxEnabled && (!taxEnabled || taxPercentage == other.taxPercentage)
    case .breaks:
      breakEnabled == other.breakEnabled && breakMethod == other.breakMethod
        && breakThresholdHours == other.breakThresholdHours
        && breakDeductionMinutes == other.breakDeductionMinutes
        && savedBreakOffsetMinutes == other.savedBreakOffsetMinutes
    }
  }

  mutating func copySettings(in section: WageSnapshotEditorSection, from other: Self) {
    switch section {
    case .wage:
      hourlyWage = other.hourlyWage
      wageLevel = other.wageLevel
      tariffTypeId = other.tariffTypeId
      wageAddition = other.wageAddition
      // Custom pay has no marker, and the server would strip the agreement's daily limit if one stayed.
      if tariffTypeId == nil { overtime = overtime.markingAgreement(nil) }
    case .supplements:
      supplements = SupplementRulesSnapshot(
        rules: other.supplements.rules.agreementRules + supplements.rules.localRules)
    case .localSupplements:
      supplements = SupplementRulesSnapshot(
        rules: supplements.rules.agreementRules + other.supplements.rules.localRules)
    case .overtime:
      overtime = tariffTypeId == nil ? other.overtime.markingAgreement(nil) : other.overtime
    case .tax:
      taxEnabled = other.taxEnabled
      taxPercentage = other.taxPercentage
    case .breaks:
      breakEnabled = other.breakEnabled
      breakMethod = other.breakMethod
      breakThresholdHours = other.breakThresholdHours
      breakDeductionMinutes = other.breakDeductionMinutes
      breakOffsetMinutes = other.breakOffsetMinutes
    }
  }

  /// Whether this later entry still has `other`'s settings, so a change to them carries forward.
  /// An older build saves overtime without its owner, so a missing owner matches either.
  func sharesSettings(with other: Self, in section: WageSnapshotEditorSection) -> Bool {
    guard section == .overtime, overtime.followsAgreement == nil else {
      return hasSameSettings(as: other, in: section)
    }
    var assumed = self
    assumed.overtime = overtime.markingAgreement(other.overtime.followsAgreement)
    return assumed.hasSameSettings(as: other, in: section)
  }

  func sectionsDiffering(from other: Self) -> [WageSnapshotEditorSection] {
    WageSnapshotEditorSection.allCases.filter { !hasSameSettings(as: other, in: $0) }
  }

  /// Create input from an existing snapshot
  init(from snapshot: WageSnapshot) {
    if let fromDateString = snapshot.from_date {
      self.fromDate = Date.fromISODateString(fromDateString)
    } else {
      self.fromDate = nil
    }
    self.hourlyWage = snapshot.hourly_wage
    self.wageLevel = snapshot.wage_level
    self.supplements = snapshot.supplements
    self.overtime = snapshot.overtime
    self.taxEnabled = snapshot.effectiveTaxEnabled
    self.taxPercentage = snapshot.effectiveTaxPercentage
    self.breakEnabled = snapshot.effectiveBreakEnabled && snapshot.breakMethod != .none
    self.breakMethod = snapshot.breakMethod
    self.breakThresholdHours = snapshot.effectiveBreakThresholdHours
    self.breakDeductionMinutes = snapshot.effectiveBreakDeductionMinutes
    self.breakOffsetMinutes = snapshot.break_offset_minutes
    self.tariffTypeId = snapshot.tariff_type_id
    self.wageAddition = snapshot.wage_addition
  }

  /// Create default input for new snapshot
  init(prefillFrom snapshot: WageSnapshot? = nil) {
    self.fromDate = Date()

    if let snapshot {
      self.hourlyWage = snapshot.hourly_wage
      self.wageLevel = snapshot.wage_level
      self.supplements = snapshot.supplements
      self.overtime = snapshot.overtime
      self.taxEnabled = snapshot.effectiveTaxEnabled
      self.taxPercentage = snapshot.effectiveTaxPercentage
      self.breakEnabled = snapshot.effectiveBreakEnabled && snapshot.breakMethod != .none
      self.breakMethod = snapshot.breakMethod
      self.breakThresholdHours = snapshot.effectiveBreakThresholdHours
      self.breakDeductionMinutes = snapshot.effectiveBreakDeductionMinutes
      self.breakOffsetMinutes = snapshot.break_offset_minutes
      self.tariffTypeId = snapshot.tariff_type_id
      self.wageAddition = snapshot.wage_addition
    } else {
      self.hourlyWage = 184.54
      self.wageLevel = 1
      self.supplements = SupplementRulesSnapshot(rules: PayrollCalculator.presetSupplementRules)
      self.overtime = .disabled
      self.taxEnabled = false
      self.taxPercentage = 0
      self.breakEnabled = true
      self.breakMethod = .proportional
      self.breakThresholdHours = 5.5
      self.breakDeductionMinutes = 30
      self.tariffTypeId = nil
    }
  }
}

// MARK: - WageSnapshotEditorInput Extension

extension WageSnapshotEditorInput {
  /// Create input with explicit values (for editor sheet)
  init(
    fromDate: Date?,
    hourlyWage: Double,
    wageLevel: Int?,
    supplements: SupplementRulesSnapshot,
    overtime: OvertimeConfig = .disabled,
    taxEnabled: Bool,
    taxPercentage: Double,
    breakEnabled: Bool,
    breakMethod: BreakMethod,
    breakThresholdHours: Double,
    breakDeductionMinutes: Int,
    breakOffsetMinutes: Int? = nil,
    tariffTypeId: String? = nil,
    wageAddition: Double? = nil
  ) {
    self.fromDate = fromDate
    self.hourlyWage = hourlyWage
    self.wageLevel = wageLevel
    self.supplements = supplements
    self.overtime = overtime
    self.taxEnabled = taxEnabled
    self.taxPercentage = taxPercentage
    self.breakEnabled = breakEnabled
    self.breakMethod = breakMethod
    self.breakThresholdHours = breakThresholdHours
    self.breakDeductionMinutes = breakDeductionMinutes
    self.breakOffsetMinutes = breakOffsetMinutes
    self.tariffTypeId = tariffTypeId
    self.wageAddition = wageAddition
  }
}
