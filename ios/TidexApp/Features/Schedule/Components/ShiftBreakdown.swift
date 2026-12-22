import AppIntents
import SwiftUI

// MARK: - Supplement Segment

/// One supplement over adjacent minutes at one rate, for display. `group` is its stacking group
/// ("" for none).
struct SupplementSegment: Identifiable, Equatable {
  let fromMin: Double
  let toMin: Double
  let rate: Double
  let actualHours: Double
  var isOvertime: Bool = false
  var group: String = ""

  var id: String { "\(fromMin)-\(toMin)-\(rate)-\(isOvertime)-\(group)" }

  /// The own-wage addition over the agreement's table rate, shown as «Fast tillegg».
  var isWageAddition: Bool { group == SupplementPart.wageAdditionGroup }

  /// The payout sheet's merge key: the wage addition by rate alone, as its times follow each shift.
  var payoutKey: String { isWageAddition ? "\(group)-\(rate)" : id }

  /// The wage addition first, as it spans the shift, then rows by time, rate and id, as the
  /// payout sheet lists them.
  static func isOrderedBefore(_ lhs: Self, _ rhs: Self) -> Bool {
    if lhs.isWageAddition != rhs.isWageAddition { return lhs.isWageAddition }
    if lhs.fromMin != rhs.fromMin { return lhs.fromMin < rhs.fromMin }
    if lhs.toMin != rhs.toMin { return lhs.toMin < rhs.toMin }
    if lhs.rate != rhs.rate { return lhs.rate < rhs.rate }
    return lhs.id < rhs.id
  }

  func pays(_ part: SupplementPart) -> Bool {
    part.rate == rate && part.group == group && part.isOvertime == isOvertime
  }

  /// One row per supplement: each part continues its own row while the next minutes pay it at
  /// the same rate, so supplements that overlap stay apart instead of showing as their sum.
  static func grouped(from periods: [WagePeriod]) -> [Self] {
    var result: [Self] = []
    var open: [String: Int] = [:]
    for period in periods where period.durationMinutes > 0 {
      for part in period.supplementParts where part.rate > 0 {
        let lane = "\(part.isOvertime)|\(part.group)"
        if let index = open[lane], result[index].toMin == period.fromMin,
          result[index].rate == part.rate
        {
          let last = result[index]
          result[index] = Self(
            fromMin: last.fromMin, toMin: period.toMin, rate: last.rate,
            actualHours: last.actualHours + period.durationHours, isOvertime: last.isOvertime,
            group: last.group)
          continue
        }
        result.append(
          Self(
            fromMin: period.fromMin, toMin: period.toMin, rate: part.rate,
            actualHours: period.durationHours, isOvertime: part.isOvertime, group: part.group))
        open[lane] = result.count - 1
      }
    }
    // The wage addition spans the shift, so it leads; the rest keep their time order.
    return result.filter(\.isWageAddition) + result.filter { !$0.isWageAddition }
  }

  /// "21:00", or "01:00⁺¹" past midnight. An end on a midnight reads 24:00 of the day before, so a
  /// row that runs to the end of the shift day ends at 24:00 instead of 00:00⁺¹.
  /// Matches `segmentClock` in `@payroll` breakdown.ts.
  static func formatTime(_ minutes: Double, isEnd: Bool = false) -> String {
    let dayLength = 1_440  // swiftlint:disable:this no_magic_numbers
    let whole = Int(minutes)
    let endsOnMidnight = isEnd && whole > 0 && whole % dayLength == 0
    let dayOffset =
      endsOnMidnight
      ? whole / dayLength - 1 : Int((Double(whole) / Double(dayLength)).rounded(.down))
    let clock = endsOnMidnight ? dayLength : whole - dayOffset * dayLength
    let base = String(format: "%02d:%02d", clock / 60, clock % 60)
    return dayOffset == 0 ? base : base + superscriptOffset(dayOffset)
  }

  /// A day offset as a superscript, such as "⁺¹".
  private static func superscriptOffset(_ offset: Int) -> String {
    let digits: [Character] = ["⁰", "¹", "²", "³", "⁴", "⁵", "⁶", "⁷", "⁸", "⁹"]
    let magnitude = String(abs(offset)).compactMap { $0.wholeNumberValue.map { digits[$0] } }
    return (offset < 0 ? "⁻" : "⁺") + String(magnitude)
  }

  /// Formatted time range string
  var timeRange: String {
    "\(Self.formatTime(fromMin)) – \(Self.formatTime(toMin, isEnd: true))"
  }

  /// Total supplement amount for this segment
  var amount: Double {
    actualHours * rate
  }
}

struct BreakDeductionBreakdown: Equatable {
  let parts: [BreakDeductionPart]

  var totalAmount: Double {
    parts.reduce(0) { $0 + $1.amount }
  }

  static func basePay(for periods: [WagePeriod]) -> Double {
    PayrollCalculator.payTotals(for: periods).base
  }

  static func supplementPay(for periods: [WagePeriod]) -> Double {
    PayrollCalculator.payTotals(for: periods).supplement
  }

  /// What the break took, from base pay and each supplement. Nil when it took nothing.
  static func make(for computed: ShiftComputed) -> Self? {
    guard computed.breakAudit.deductedHours > 0 else { return nil }
    let originalPeriods = computed.preBreakWagePeriods
    let adjustedPeriods = computed.wagePeriods
    var parts: [BreakDeductionPart] = []

    let baseAmount = roundedCurrency(
      max(0, basePay(for: originalPeriods) - basePay(for: adjustedPeriods)))
    let baseHours = deductedBaseHours(
      originalPeriods: originalPeriods,
      adjustedPeriods: adjustedPeriods
    )

    if isDisplayable(baseAmount) {
      parts.append(
        BreakDeductionPart(
          id: "base",
          kind: .base,
          supplementSegment: nil,
          hours: baseHours,
          rate: baseHours > 0 ? baseAmount / baseHours : nil,
          amount: baseAmount
        ))
    }

    parts.append(
      contentsOf: supplementParts(
        originalPeriods: originalPeriods,
        adjustedPeriods: adjustedPeriods,
        paidSupplementPay: computed.supplementPay
      )
    )

    guard !parts.isEmpty else {
      return nil
    }
    return Self(parts: parts)
  }

  private static func supplementParts(
    originalPeriods: [WagePeriod],
    adjustedPeriods: [WagePeriod],
    paidSupplementPay: Double
  ) -> [BreakDeductionPart] {
    let parts = SupplementSegment.grouped(from: originalPeriods).compactMap { row in
      supplementPart(originalPeriods: originalPeriods, adjustedPeriods: adjustedPeriods, row: row)
    }
    return allocatingRemainder(
      to: parts, originalPeriods: originalPeriods, paidSupplementPay: paidSupplementPay)
  }

  private static func supplementPart(
    originalPeriods: [WagePeriod],
    adjustedPeriods: [WagePeriod],
    row: SupplementSegment
  ) -> BreakDeductionPart? {
    let originalMetrics = overlappingMetrics(periods: originalPeriods, row: row)
    let adjustedMetrics = overlappingMetrics(periods: adjustedPeriods, row: row)
    let deductedHours = max(0, originalMetrics.hours - adjustedMetrics.hours)
    let amount = roundedCurrency(max(0, originalMetrics.pay - adjustedMetrics.pay))

    guard deductedHours > 0 else { return nil }
    let segment = SupplementSegment(
      fromMin: row.fromMin, toMin: row.toMin, rate: row.rate, actualHours: deductedHours,
      isOvertime: row.isOvertime, group: row.group)
    return BreakDeductionPart(
      id: "supplement-\(segment.id)",
      kind: .supplement,
      supplementSegment: segment,
      hours: deductedHours,
      rate: row.rate,
      amount: amount
    )
  }

  private static func allocatingRemainder(
    to parts: [BreakDeductionPart],
    originalPeriods: [WagePeriod],
    paidSupplementPay: Double
  ) -> [BreakDeductionPart] {
    // The visible deduction must equal the difference of the rounded pay components.
    // Allocate any fractional-cent remainder without inventing an extra deduction row.
    // The shift's own supplement pay is the component to land on: an own-wage addition makes it
    // gross minus base pay, which can be a cent off the rounded sum of its periods.
    var remaining = roundedCurrency(
      max(0, supplementPay(for: originalPeriods) - paidSupplementPay))
    return parts.enumerated().compactMap { index, part in
      let amount = index == parts.count - 1 ? remaining : min(part.amount, remaining)
      remaining = roundedCurrency(remaining - amount)
      guard isDisplayable(amount) else { return nil }
      return BreakDeductionPart(
        id: part.id, kind: part.kind, supplementSegment: part.supplementSegment,
        hours: part.hours, rate: part.rate, amount: amount
      )
    }
  }

  /// Hours and pay of one row's supplement within the row's minutes.
  private static func overlappingMetrics(
    periods: [WagePeriod],
    row: SupplementSegment
  ) -> (hours: Double, pay: Double) {
    periods
      .filter { $0.supplementParts.contains(where: row.pays) }
      .reduce((hours: 0, pay: 0)) { total, current in
        let overlapStart = max(current.fromMin, row.fromMin)
        let overlapEnd = min(current.toMin, row.toMin)
        guard overlapEnd > overlapStart else {
          return total
        }
        let hours = (overlapEnd - overlapStart) / 60.0
        return (
          hours: total.hours + hours,
          pay: total.pay + payFor(hours: hours, rate: row.rate)
        )
      }
  }

  private static func deductedBaseHours(
    originalPeriods: [WagePeriod],
    adjustedPeriods: [WagePeriod]
  ) -> Double {
    let originalHours = originalPeriods.reduce(0) { $0 + max(0, $1.durationHours) }
    let adjustedHours = adjustedPeriods.reduce(0) { $0 + max(0, $1.durationHours) }
    return max(0, originalHours - adjustedHours)
  }

  private static func roundedCurrency(_ amount: Double) -> Double {
    (amount * 100).rounded() / 100
  }

  private static func payFor(hours: Double, rate: Double) -> Double {
    hours * rate
  }

  private static func isDisplayable(_ amount: Double) -> Bool {
    roundedCurrency(amount) > 0
  }
}

struct BreakDeductionPart: Identifiable, Equatable {
  enum Kind: Equatable {
    case base
    case supplement
  }

  let id: String
  let kind: Kind
  let supplementSegment: SupplementSegment?
  let hours: Double
  let rate: Double?
  let amount: Double
}
