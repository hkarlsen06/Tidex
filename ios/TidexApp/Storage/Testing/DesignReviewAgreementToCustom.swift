#if DEBUG
  import SwiftUI

  /// Pay settings for a job on an agreement whose night rule adds to its weekend rules, so
  /// switching it to custom pay shows how the copied rules combine.
  internal struct DesignReviewAgreementToCustom: View {
    @State private var saved: String?

    var body: some View {
      if let saved {
        Text(verbatim: saved).accessibilityIdentifier("pay-history.saved-result")
      } else {
        WageSnapshotEditorSheet(
          route: .correct(Self.snapshot), snapshots: [Self.snapshot],
          schedule: PayoutSchedule(
            periods: .always(.calendarMonth), payrollDay: 15, paydayHistory: []),
          onSave: { change in
            guard let input = change.snapshot?.settings else { return false }
            saved =
              "\(input.tariffTypeId ?? "custom")|"
              + input.supplements.rules.map { $0.combination.isAddsOnTop ? "top" : "highest" }
              .joined(separator: ",")
            return true
          }, onCancel: {}
        )
      }
    }

    private static let snapshot = WageSnapshot(
      id: "design-agreement", user_id: "design-preview", from_date: nil,
      hourly_wage: 246.22, wage_level: 1, tariff_type_id: "vekteroverenskomst",
      supplements: SupplementRulesSnapshot(rules: [
        SupplementRule(
          days: [1, 2, 3, 4, 5, 6, 7], from: "21:00", to: "06:00", rate: 28, stackingGroup: "night"),
        SupplementRule(days: [6], from: "13:00", to: "24:00", rate: 48, stackingGroup: "weekend"),
        SupplementRule(days: [7], from: "00:00", to: "24:00", rate: 48, stackingGroup: "weekend"),
      ]),
      tax_enabled: false, tax_percentage: 0, break_enabled: false,
      break_method: BreakMethod.proportional.rawValue, break_threshold_hours: 5.5,
      break_deduction_minutes: 30, created_at: nil
    )
  }
#endif
