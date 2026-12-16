#if DEBUG
  import SwiftUI

  /// An HK–Virke retail entry with a local night supplement and a break at a set time.
  struct DesignReviewLocalSupplements: View {
    @State private var snapshot: WageSnapshot?

    var body: some View {
      Group {
        if let snapshot {
          WageSnapshotEditorSheet(
            route: .correct(snapshot),
            snapshots: [snapshot],
            schedule: PayoutSchedule(
              periods: .always(.calendarMonth), payrollDay: 15, paydayHistory: []),
            onSave: { _ in true }, onCancel: {})
        } else {
          ProgressView()
        }
      }
      .task {
        guard snapshot == nil,
          let version = try? TariffCatalogueFixture.load().versions.first(where: {
            $0.tariff_type_id == "hk_retail"
          })
        else { return }
        let night = SupplementRule(
          days: Array(1...7), from: "00:00", to: "06:00", rate: 110, origin: .local)
        snapshot = WageSnapshot(
          id: "local-supplements", user_id: "design-preview", from_date: "2026-11-06",
          hourly_wage: version.rates["2"] ?? 0, wage_level: 2,
          tariff_type_id: version.tariff_type_id,
          supplements: SupplementRulesSnapshot(rules: version.supplements.rules + [night]),
          overtime: version.effectiveOvertime, tax_enabled: false, tax_percentage: nil,
          break_enabled: true, break_method: "fixed_offset", break_threshold_hours: 5.5,
          break_deduction_minutes: 30, break_offset_minutes: 120, created_at: nil)
      }
    }
  }
#endif
