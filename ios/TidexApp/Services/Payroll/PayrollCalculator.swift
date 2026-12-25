import Foundation

/// Pure payroll calculation logic
/// Port of lib/payroll/calc.ts
struct PayrollCalculator {

  static let presetOvertimeConfig = OvertimeConfig.seededDefaults

  typealias PayTotals = PayrollPayTotals

  // MARK: - Public API

  /// Compute payroll for a single shift
  /// - Parameters:
  ///   - shift: The shift data
  ///   - snapshot: Wage snapshot containing wage, supplement, tax, and break settings
  /// - Returns: Computed payroll data including gross pay, hours, and breakdown
  static func computeShift(
    _ shift: ShiftRow,
    snapshot: WageSnapshot?
  ) -> ShiftComputed {
    PayrollEngine.appComputed(
      SharingComputeCore.computeShift(
        shift: PayrollEngine.sharingShift(shift),
        snapshot: snapshot.map(PayrollEngine.sharingSnapshot), mode: .visible),
      id: shift.id)
  }

  /// Preserve minute precision and round once per pay component, independent of period splits.
  static func payTotals(for periods: [WagePeriod]) -> PayTotals {
    SharingComputeCore.payTotals(for: periods)
  }
}
