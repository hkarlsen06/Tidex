#if DEBUG
  import SwiftUI

  /// The shift supplements editor for Saturday 26 December 2026, a public holiday, on a
  /// hand-entered job or on an agreement job.
  internal struct DesignReviewHolidaySupplements: View {
    let agreement: Bool

    var body: some View {
      CustomSupplementsEditorSheet(
        shift: Self.holidayShift,
        currency: "kr",
        wageSnapshot: Self.holidaySnapshot(agreement: agreement),
        onSave: { _ in },
        onCancel: {}
      )
    }

    private static func holidaySnapshot(agreement: Bool) -> WageSnapshot {
      .init(
        id: "design-holiday-wage", user_id: "design-preview", from_date: nil,
        hourly_wage: 215, wage_level: nil, tariff_type_id: agreement ? "hk_retail" : nil,
        supplements: SupplementRulesSnapshot(rules: [
          SupplementRule(days: [6, 7], from: "00:00", to: "21:00", rate: 30)
        ]),
        tax_enabled: false, tax_percentage: 0, break_enabled: false,
        break_method: BreakMethod.proportional.rawValue, break_threshold_hours: 5.5,
        break_deduction_minutes: 30, created_at: nil
      )
    }

    private static var holidayShift: ShiftWithComputations {
      let row: ShiftRow = .init(
        id: "design-holiday", user_id: nil, shift_date: "2026-12-26",
        start_time: "17:00", end_time: "21:00", custom_supplements: nil
      )
      return ShiftWithComputations(
        shift: row,
        computed: PayrollCalculator.computeShift(row, snapshot: holidaySnapshot(agreement: false)),
        taxEnabled: false, taxPercentage: 0
      )
    }
  }
#endif
