import Foundation

struct WageEditorDraft {
  let canUseTariff: Bool
  private(set) var source: WageSnapshot?

  var usePreset: Bool
  var wageLevel = 1
  var customWage: Double = 200
  var usesSavedTariffRates = false
  /// On an agreement, how much the wage differs from the table rate. Kept when the level or the
  /// agreement period changes, and reset when the agreement changes.
  var wageAddition: Double = 0
  /// The table rate the saved entry's wage builds on, while `usesSavedTariffRates` holds.
  private(set) var savedTableRate: Double?
  var savedTariffSupplements = SupplementRulesSnapshot(rules: [])
  var tariffTypeId: String?
  var tariffVersion: TariffVersion?
  var isLoadingTariff = false
  /// Every row of the entry's rules. On an agreement only the rows tagged local are saved, and
  /// the agreement's own rules come from the tariff.
  var supplements: [OnboardingSupplementRule] = []
  var overtimeEnabled = false
  var overtimeThresholdHours = OvertimeConfig.defaultWeeklyThresholdHours
  /// Nil when only the weekly limit applies.
  var overtimeDailyThresholdHours: Double?
  /// The agreement's first day for its daily limit, saved only while the limit keeps the agreement's
  /// hours. A limit of other hours is the user's own and counts on every day.
  private var overtimeDailyThresholdStart: (hours: Double, from: String)?
  var overtimeRules: [OvertimeRuleDraft] = []
  var retainSupplements = false
  var premiumBaseMultiplier: Double?
  var overtimeBaseRate: Double?
  var retainedSupplements: [SupplementRule]?
  var breakEnabled = true
  var breakMethod: BreakMethod = .proportional
  var breakThresholdHours = 5.5
  var breakDeductionMinutes = 30
  /// Minutes after the shift starts when a `.fixedOffset` break begins.
  var breakOffsetMinutes = WageEditorDraft.defaultBreakOffsetMinutes
  var taxEnabled = false
  var taxPercentage: Double = 0

  /// Sections an earlier rebase kept as the user's own, also where one now matches `source`.
  private var keptSections: Set<WageSnapshotEditorSection> = []

  private var untouchedSupplements:
    (rows: [OnboardingSupplementRule], saved: SupplementRulesSnapshot)?
  /// The local rows an agreement entry opened with, and the rules they saved as.
  private var untouchedLocal: (rows: [OnboardingSupplementRule], saved: [SupplementRule])?
  private var untouchedOvertime: (edited: OvertimeConfig, saved: OvertimeConfig)?

  /// Where a fixed-time break starts when the entry has no saved offset.
  static let defaultBreakOffsetMinutes = 120

  /// Where the daily overtime limit starts when someone switches it on.
  static let defaultDailyOvertimeHours = 9.0

  /// Agreements are Norwegian. A job already on one keeps the option.
  static func offersAgreements(currency: String, existing wageLevel: Int?) -> Bool {
    currency == "kr" && (wageLevel != nil || Locale.isNorwegianUser())
  }

  init(source: WageSnapshot?, canUseTariff: Bool) {
    self.canUseTariff = canUseTariff
    self.source = source
    usePreset = canUseTariff
    if let source {
      load(WageSnapshotEditorInput(from: source))
      usesSavedTariffRates = source.wage_level != nil
    } else {
      setOvertime(canUseTariff ? PayrollCalculator.presetOvertimeConfig : .disabled)
    }
  }

  var overtimeConfig: OvertimeConfig {
    OvertimeConfig(
      enabled: overtimeEnabled,
      weeklyThresholdHours: overtimeThresholdHours,
      dailyThresholdHours: overtimeDailyThresholdHours,
      dailyThresholdFrom: overtimeDailyThresholdStart.flatMap {
        $0.hours == overtimeDailyThresholdHours ? $0.from : nil
      },
      rules: overtimeRules.map { $0.toRule() },
      retainSupplements: retainSupplements,
      premiumBaseMultiplier: premiumBaseMultiplier,
      baseRate: overtimeBaseRate,
      retainedSupplements: retainedSupplements
    )
  }

  var resolvedSupplements: SupplementRulesSnapshot {
    guard canUseTariff, usePreset else {
      if let untouchedSupplements, untouchedSupplements.rows == supplements {
        return untouchedSupplements.saved
      }
      return SupplementRulesSnapshot(rules: supplements.map { $0.toSupplementRule() })
    }
    // The agreement's rules follow the tariff level and version. The user's local rules stay.
    let agreement =
      usesSavedTariffRates
      ? savedTariffSupplements : tariffVersion?.supplements ?? SupplementRulesSnapshot(rules: [])
    let rows = supplements.filter(\.isLocal)
    let local =
      untouchedLocal.flatMap { $0.rows == rows ? $0.saved : nil }
      ?? rows.map { $0.toSupplementRule() }
    return SupplementRulesSnapshot(rules: agreement.rules.agreementRules + local)
  }

  var canSave: Bool {
    guard overtimeConfig.isValidForEditing else { return false }
    if canUseTariff, usePreset {
      guard usesSavedTariffRates || !isLoadingTariff, tableRate != nil else { return false }
      return hourlyWage.isFinite && hourlyWage > 0
    }
    return customWage.isFinite && customWage > 0
  }

  /// The agreement's table rate for the level, which the user's addition goes on top of. Nil on
  /// custom pay and while the agreement's rates are loading.
  var tableRate: Double? {
    guard canUseTariff, usePreset else { return nil }
    return usesSavedTariffRates ? savedTableRate : tariffVersion?.rate(forLevel: wageLevel)
  }

  /// The hourly wage this entry saves.
  var hourlyWage: Double {
    guard canUseTariff, usePreset else { return customWage }
    guard let tableRate else { return customWage }
    return AgreementWage.wage(tableRate: tableRate, addition: wageAddition)
  }

  /// Sets the agreement wage the user typed, as an addition to the table rate.
  mutating func setAgreementWage(_ wage: Double) {
    guard let tableRate, wage.isFinite, wage > 0 else { return }
    wageAddition = AgreementWage.addition(wage: wage, tableRate: tableRate)
  }

  /// Another agreement has another table, so the user's addition starts over.
  mutating func resetWageAddition() {
    wageAddition = 0
  }

  /// Whether the daily limit is on. Off removes it, so the entry saves without one.
  var countsOvertimePerDay: Bool {
    get { overtimeDailyThresholdHours != nil }
    set { overtimeDailyThresholdHours = newValue ? Self.defaultDailyOvertimeHours : nil }
  }

  /// Turning overtime on for the first time starts from the agreement's overtime on an agreement,
  /// else from one rate for every hour.
  mutating func setOvertimeEnabled(_ enabled: Bool) {
    overtimeEnabled = enabled
    guard enabled, overtimeRules.isEmpty else { return }
    if canUseTariff, usePreset, let agreement = tariffVersion?.effectiveOvertime,
      !agreement.rules.isEmpty
    {
      setOvertime(agreement.markingAgreement(nil))
      overtimeEnabled = true
      return
    }
    overtimeThresholdHours = OvertimeConfig.defaultWeeklyThresholdHours
    overtimeDailyThresholdHours = nil
    overtimeDailyThresholdStart = nil
    overtimeRules = OvertimeRates.oneRate.map { OvertimeRuleDraft($0) }
  }

  func input(fromDate: Date?) -> WageSnapshotEditorInput {
    let usesTariff = canUseTariff && usePreset
    let wage = hourlyWage
    var overtime = overtimeConfig
    if let untouchedOvertime, untouchedOvertime.edited == overtime {
      overtime = untouchedOvertime.saved
    } else if usesTariff {
      let agreement = tariffVersion?.effectiveOvertime.markingAgreement(nil)
      overtime = overtime.markingAgreement(agreement == overtime)
    }
    if !usesTariff { overtime = overtime.markingAgreement(nil) }
    return WageSnapshotEditorInput(
      fromDate: fromDate,
      hourlyWage: wage,
      wageLevel: usesTariff ? wageLevel : nil,
      supplements: resolvedSupplements,
      overtime: overtime,
      taxEnabled: taxEnabled,
      taxPercentage: taxPercentage,
      breakEnabled: breakEnabled,
      breakMethod: breakEnabled && breakMethod == .none ? .proportional : breakMethod,
      breakThresholdHours: breakThresholdHours,
      breakDeductionMinutes: breakDeductionMinutes,
      breakOffsetMinutes: breakMethod == .fixedOffset ? breakOffsetMinutes : nil,
      tariffTypeId: usesTariff
        ? (usesSavedTariffRates ? source?.tariff_type_id : tariffTypeId) : nil,
      wageAddition: usesTariff ? wageAddition : nil
    )
  }

  mutating func rebase(onto next: WageSnapshot) {
    guard let previous = source, previous.id != next.id else { return }
    let current = input(fromDate: nil)
    // The date picker passes through other entries on its way, and one of them may have the very
    // value the user typed. Once theirs, a section stays theirs.
    keptSections.formUnion(current.editedSections(since: WageSnapshotEditorInput(from: previous)))
    let inheritsWage =
      !keptSections.contains(.wage) && current.hourlyWage == previous.hourly_wage
      && current.wageLevel == previous.wage_level && current.tariffTypeId == previous.tariff_type_id
    source = next
    load(current.rebasingSettings(onto: next, keeping: keptSections))
    if inheritsWage { usesSavedTariffRates = usePreset }
  }

  mutating func applyTariffOvertimeDefault(force: Bool) {
    guard canUseTariff, usePreset, force || source == nil else { return }
    setOvertime(tariffVersion?.effectiveOvertime ?? PayrollCalculator.presetOvertimeConfig)
    // Picking the agreement's overtime makes the entry follow it, even where the saved copy matched.
    untouchedOvertime = nil
  }

  private mutating func load(_ input: WageSnapshotEditorInput) {
    usePreset = canUseTariff && input.wageLevel != nil
    wageLevel = input.wageLevel ?? 1
    customWage = input.hourlyWage
    tariffTypeId = input.tariffTypeId
    wageAddition = input.wageLevel == nil ? 0 : input.wageAddition ?? 0
    savedTableRate =
      input.wageLevel == nil ? nil : AgreementWage.rounded(input.hourlyWage - wageAddition)
    // A custom job's copied agreement rules show with the user's combinations. A local rule has
    // none to resolve.
    let rules = input.supplements.rules
    supplements = (rules.agreementRules.withUserCombinations() + rules.localRules)
      .map(OnboardingSupplementRule.init)
    savedTariffSupplements = input.supplements
    let localRows = supplements.filter(\.isLocal)
    untouchedLocal = (localRows, rules.localRules)
    // Switching an agreement entry to custom pay saves the rows, which carry the user's combinations.
    untouchedSupplements = input.wageLevel == nil ? (supplements, input.supplements) : nil
    setOvertime(input.overtime)
    untouchedOvertime = (overtimeConfig, input.overtime)
    taxEnabled = input.taxEnabled
    taxPercentage = input.taxPercentage
    breakEnabled = input.breakEnabled
    breakMethod = input.breakMethod
    breakThresholdHours = input.breakThresholdHours
    breakDeductionMinutes = input.breakDeductionMinutes
    breakOffsetMinutes = input.breakOffsetMinutes ?? Self.defaultBreakOffsetMinutes
  }

  private mutating func setOvertime(_ overtime: OvertimeConfig) {
    overtimeEnabled = overtime.enabled
    overtimeThresholdHours = overtime.weeklyThresholdHours
    overtimeDailyThresholdHours = overtime.dailyThresholdHours
    overtimeDailyThresholdStart = overtime.dailyThresholdHours.flatMap { hours in
      overtime.dailyThresholdFrom.map { (hours, $0) }
    }
    overtimeRules = overtime.rules.map { OvertimeRuleDraft($0) }
    retainSupplements = overtime.retainSupplements
    premiumBaseMultiplier = overtime.premiumBaseMultiplier
    overtimeBaseRate = overtime.baseRate
    retainedSupplements = overtime.retainedSupplements
  }
}
