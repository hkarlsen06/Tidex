import Foundation

struct WageEditorDraft {
  let canUseTariff: Bool
  private(set) var source: WageSnapshot?

  var usePreset: Bool
  var wageLevel = 1
  var customWage: Double = 200
  var usesSavedTariffRates = false
  var savedTariffSupplements = SupplementRulesSnapshot(rules: [])
  var tariffTypeId: String?
  var tariffVersion: TariffVersion?
  var isLoadingTariff = false
  var supplements: [OnboardingSupplementRule] = []
  var overtimeEnabled = false
  var overtimeThresholdHours = OvertimeConfig.defaultWeeklyThresholdHours
  var overtimeRules: [OvertimeRuleDraft] = []
  var retainSupplements = false
  var premiumBaseMultiplier: Double?
  var overtimeBaseRate: Double?
  var retainedSupplements: [SupplementRule]?
  var breakEnabled = true
  var breakMethod: BreakMethod = .proportional
  var breakThresholdHours = 5.5
  var breakDeductionMinutes = 30
  var taxEnabled = false
  var taxPercentage: Double = 0

  private var untouchedSupplements:
    (rows: [OnboardingSupplementRule], saved: SupplementRulesSnapshot)?
  private var untouchedOvertime: (edited: OvertimeConfig, saved: OvertimeConfig)?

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
    if usesSavedTariffRates { return savedTariffSupplements }
    return tariffVersion?.supplements ?? SupplementRulesSnapshot(rules: [])
  }

  var canSave: Bool {
    guard overtimeConfig.isValidForEditing else { return false }
    if canUseTariff, usePreset {
      return usesSavedTariffRates
        || (!isLoadingTariff && tariffVersion?.rate(forLevel: wageLevel) != nil)
    }
    return customWage.isFinite && customWage > 0
  }

  /// The hourly wage this entry saves.
  var hourlyWage: Double {
    canUseTariff && usePreset && !usesSavedTariffRates
      ? tariffVersion?.rate(forLevel: wageLevel) ?? customWage : customWage
  }

  /// Turning overtime on for the first time starts from one rate for every hour.
  mutating func setOvertimeEnabled(_ enabled: Bool) {
    overtimeEnabled = enabled
    guard enabled, overtimeRules.isEmpty else { return }
    overtimeThresholdHours = OvertimeConfig.defaultWeeklyThresholdHours
    overtimeRules = OvertimeRates.oneRate.map { OvertimeRuleDraft($0) }
  }

  func input(fromDate: Date?) -> WageSnapshotEditorInput {
    let usesTariff = canUseTariff && usePreset
    let wage = hourlyWage
    var overtime = overtimeConfig
    if let untouchedOvertime, untouchedOvertime.edited == overtime {
      overtime = untouchedOvertime.saved
    }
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
      tariffTypeId: usesTariff
        ? (usesSavedTariffRates ? source?.tariff_type_id : tariffTypeId) : nil
    )
  }

  mutating func rebase(onto next: WageSnapshot) {
    guard let previous = source, previous.id != next.id else { return }
    let current = input(fromDate: nil)
    let inheritsWage =
      current.hourlyWage == previous.hourly_wage
      && current.wageLevel == previous.wage_level && current.tariffTypeId == previous.tariff_type_id
    source = next
    load(current.rebasingUneditedSettings(from: previous, onto: next))
    if inheritsWage { usesSavedTariffRates = usePreset }
  }

  mutating func applyTariffOvertimeDefault(force: Bool) {
    guard canUseTariff, usePreset, force || source == nil else { return }
    setOvertime(tariffVersion?.effectiveOvertime ?? PayrollCalculator.presetOvertimeConfig)
  }

  private mutating func load(_ input: WageSnapshotEditorInput) {
    usePreset = canUseTariff && input.wageLevel != nil
    wageLevel = input.wageLevel ?? 1
    customWage = input.hourlyWage
    tariffTypeId = input.tariffTypeId
    // A custom job's copied agreement rules show with the user's combinations.
    supplements = input.supplements.rules.withUserCombinations().map(OnboardingSupplementRule.init)
    savedTariffSupplements = input.supplements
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
  }

  private mutating func setOvertime(_ overtime: OvertimeConfig) {
    overtimeEnabled = overtime.enabled
    overtimeThresholdHours = overtime.weeklyThresholdHours
    overtimeRules = overtime.rules.map { OvertimeRuleDraft($0) }
    retainSupplements = overtime.retainSupplements
    premiumBaseMultiplier = overtime.premiumBaseMultiplier
    overtimeBaseRate = overtime.baseRate
    retainedSupplements = overtime.retainedSupplements
  }
}
