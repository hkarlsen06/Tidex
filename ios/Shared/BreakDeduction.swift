import Foundation

/// Result of break deduction including adjusted periods and audit trail
struct BreakDeductionResult {
  let periods: [WagePeriod]
  let audit: BreakAudit
}

/// Break deduction logic
/// Port of lib/payroll/breaks.ts
struct BreakDeduction {

  /// Apply automatic break deduction to wage periods
  /// Port of lib/payroll/breaks.ts - matches Next.js behavior exactly
  /// - Parameters:
  ///   - periods: Original wage periods
  ///   - method: Break deduction method
  ///   - thresholdHours: Minimum shift duration to trigger break deduction
  ///   - deductionHours: Hours to deduct as break
  ///   - offsetMinutes: For `.fixedOffset`, minutes after the shift starts when the break begins
  /// - Returns: Adjusted periods and audit trail
  static func applyBreakDeduction(
    periods: [WagePeriod],
    method: BreakMethod,
    thresholdHours: Double,
    deductionHours: Double,
    offsetMinutes: Double? = nil
  ) -> BreakDeductionResult {
    let totalMinutes = periods.reduce(0.0) { $0 + max(0, $1.durationMinutes) }
    let totalHours = totalMinutes / 60.0
    let thresholdHours = thresholdHours.isFinite ? max(0, thresholdHours) : totalHours

    // Only deduct if shift exceeds threshold (strict >)
    let sanitizedDeductionHours =
      deductionHours.isFinite ? min(max(deductionHours, 0), totalHours) : 0
    let toDeduct = method != .none && totalHours > thresholdHours ? sanitizedDeductionHours : 0

    var adjusted = periods
    var notes: [String] = []
    var appliedPauseWindows: [PauseWindow]?

    if totalMinutes > 0, toDeduct > 0,
      let deduction = deduct(
        periods, method: method, totalMinutes: totalMinutes, toDeduct: toDeduct,
        offsetMinutes: offsetMinutes)
    {
      // Remove empty periods (where toMin <= fromMin)
      adjusted = deduction.periods.filter { $0.toMin > $0.fromMin }
      notes = [deduction.note]
      appliedPauseWindows = deduction.pauseWindow.map { [$0] }
    }

    let paidMinutes = adjusted.reduce(0.0) { $0 + max(0, $1.durationMinutes) }
    let deductedHours = max(0, totalMinutes - paidMinutes) / 60
    return BreakDeductionResult(
      periods: adjusted,
      audit: BreakAudit(
        method: method,
        thresholdHours: thresholdHours,
        deductedHours: deductedHours,
        source: deductedHours > 0 ? .automaticBreak : .none,
        appliedPauseWindows: deductedHours > 0 ? appliedPauseWindows : nil,
        notes: notes
      )
    )
  }

  /// Where a `.fixedOffset` break starts, in minutes after the shift starts. The break keeps its
  /// full length, so a shift that ends before the break would end moves the break back to end
  /// with the shift. A missing or invalid offset does the same.
  static func fixedBreakStartMinute(
    offsetMinutes: Double?, shiftMinutes: Double, breakMinutes: Double
  ) -> Double {
    let latest = max(0, shiftMinutes - breakMinutes)
    guard let offsetMinutes, offsetMinutes.isFinite else { return latest }
    return min(max(0, offsetMinutes.rounded()), latest)
  }

  private struct Deduction {
    let periods: [WagePeriod]
    let note: String
    var pauseWindow: PauseWindow?
  }

  private static func deduct(
    _ periods: [WagePeriod], method: BreakMethod, totalMinutes: Double, toDeduct: Double,
    offsetMinutes: Double?
  ) -> Deduction? {
    // For end_of_shift, base_only and fixed_offset, use rounded minutes like Next.js
    let remaining = (toDeduct * 60).rounded()
    switch method {
    case .endOfShift:
      return Deduction(
        periods: deductFromEnd(periods, minutes: remaining), note: "Deducted at end of shift")

    case .proportional:
      return Deduction(
        periods: deductProportionally(periods, totalMinutes: totalMinutes, toDeduct: toDeduct),
        note: "Deducted proportionally across periods")

    case .baseOnly:
      return Deduction(
        periods: deductFromLowestSupplement(periods, minutes: remaining),
        note: "Deducted from base/lowest supplement periods first")

    case .fixedOffset:
      // The break is a real clock interval, so it removes the rates paid in those minutes.
      let from =
        (periods.first?.fromMin ?? 0)
        + fixedBreakStartMinute(
          offsetMinutes: offsetMinutes, shiftMinutes: totalMinutes, breakMinutes: remaining)
      let to = from + remaining
      return Deduction(
        periods: removeInterval(periods, from: from, to: to),
        note: "Deducted at a fixed time after shift start",
        pauseWindow: PauseWindow(
          start: clockTime(from, isEnd: false), end: clockTime(to, isEnd: true)))

    case .none:
      return nil
    }
  }

  /// A clock time for minutes after the shift date's midnight. An end on midnight reads 24:00.
  private static func clockTime(_ minutes: Double, isEnd: Bool) -> String {
    let whole = Int(minutes.rounded())
    let normalized = ((whole % 1_440) + 1_440) % 1_440
    if isEnd, whole > 0, normalized == 0 { return "24:00" }
    return String(format: "%02d:%02d", normalized / 60, normalized % 60)
  }

  /// Removes [from, to) from contiguous periods, keeping every other minute at its own rates.
  private static func removeInterval(_ periods: [WagePeriod], from: Double, to: Double)
    -> [WagePeriod]
  {
    periods.flatMap { period -> [WagePeriod] in
      guard to > period.fromMin, from < period.toMin else { return [period] }
      var parts: [WagePeriod] = []
      if from > period.fromMin {
        parts.append(period.with(fromMin: period.fromMin, toMin: from))
      }
      if to < period.toMin {
        parts.append(period.with(fromMin: to, toMin: period.toMin))
      }
      return parts
    }
  }

  /// Subtract from tail (last periods first)
  private static func deductFromEnd(_ periods: [WagePeriod], minutes: Double) -> [WagePeriod] {
    var adjusted = periods
    var remaining = minutes
    for index in stride(from: adjusted.count - 1, through: 0, by: -1) {
      guard remaining > 0 else { break }
      let span = adjusted[index].durationMinutes
      let cut = min(span, remaining)

      adjusted[index] = WagePeriod(
        fromMin: adjusted[index].fromMin,
        toMin: adjusted[index].toMin - cut,
        baseRate: adjusted[index].baseRate,
        supplementRate: adjusted[index].supplementRate
      )
      remaining -= cut
    }
    return adjusted
  }

  /// Deduct exact proportional fractions (NOT rounded to minutes)
  /// This matches Next.js lib/payroll/breaks.ts exactly
  private static func deductProportionally(
    _ periods: [WagePeriod],
    totalMinutes: Double,
    toDeduct: Double
  ) -> [WagePeriod] {
    var newPeriods: [WagePeriod] = []

    for period in periods {
      let span = period.durationMinutes
      let proportion = span / totalMinutes
      let cutMinutes = proportion * toDeduct * 60  // Exact, no rounding

      newPeriods.append(
        WagePeriod(
          fromMin: period.fromMin,
          toMin: period.toMin - cutMinutes,
          baseRate: period.baseRate,
          supplementRate: period.supplementRate
        ))
    }
    return newPeriods
  }

  /// Prefer periods with lowest supplement rate
  private static func deductFromLowestSupplement(
    _ periods: [WagePeriod],
    minutes: Double
  ) -> [WagePeriod] {
    var adjusted = periods
    var remaining = minutes
    // Get sorted indices by supplement rate
    let sortedIndices = adjusted.indices
      .sorted { adjusted[$0].supplementRate < adjusted[$1].supplementRate }

    for idx in sortedIndices {
      guard remaining > 0 else { break }
      let span = adjusted[idx].durationMinutes
      let cut = min(span, remaining)

      adjusted[idx] = WagePeriod(
        fromMin: adjusted[idx].fromMin,
        toMin: adjusted[idx].toMin - cut,
        baseRate: adjusted[idx].baseRate,
        supplementRate: adjusted[idx].supplementRate
      )
      remaining -= cut
    }
    return adjusted
  }
}
