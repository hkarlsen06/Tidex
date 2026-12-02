#if DEBUG
  import SwiftUI

  /// The overtime editor for three jobs. `overtime-simple` has overtime off, `overtime-rates` has
  /// day, night, Sunday and holiday rates, and `overtime-agreement` follows an agreement with set
  /// dates. Saving shows the saved overtime as text.
  struct DesignReviewOvertime: View {
    let screen: String

    @State private var snapshot: WageSnapshot?
    @State private var saved: (result: String, overtime: OvertimeConfig)?

    private static let today = Date.fromISODateString("2026-11-15") ?? .now

    var body: some View {
      Group {
        if let saved {
          VStack(spacing: Spacing.lg) {
            // The Current pay card's overtime row, as it reads after the save.
            PaySettingsSection(title: nil) {
              PaySettingsSummaryRow(
                title: .settingsPayEditorOvertimeTitle,
                value: PaySettingsSummary(currency: "kr").overtime(
                  Self.snapshot(wage: 0, overtime: saved.overtime))
              )
              .accessibilityIdentifier("overtime.saved-summary")
            }
            Text(verbatim: saved.result).accessibilityIdentifier("overtime.saved-result")
          }
          .padding()
          .frame(maxHeight: .infinity, alignment: .top)
          .background(Color.tidexBackground)
        } else if let snapshot {
          WageSnapshotEditorSheet(
            route: .change([.overtime], from: Self.today), snapshots: [snapshot],
            schedule: PayoutSchedule(
              periods: .always(.calendarMonth), payrollDay: 15, paydayHistory: []),
            onSave: { change in
              guard let input = change.snapshot?.settings else { return false }
              saved = (Self.describe(input.overtime, saved: snapshot.overtime), input.overtime)
              return true
            }, onCancel: {})
        } else {
          ProgressView()
        }
      }
      .task {
        guard snapshot == nil else { return }
        snapshot = Self.snapshot(for: screen)
      }
    }

    /// `enabled|hours|keeps supplements|ordinary rules|set-date rules|set-date rules unchanged`
    private static func describe(_ overtime: OvertimeConfig, saved: OvertimeConfig) -> String {
      let ordinary = overtime.rules.filter { $0.dates == nil }.map { rule in
        let days = rule.days.map(String.init).joined()
        let holidays = rule.appliesOnHolidays ? " H" : ""
        return "\(days) \(rule.from)-\(rule.to) \(String(format: "%g", rule.percent))\(holidays)"
      }
      let dated = overtime.rules.filter { $0.dates != nil }
      let datedUnchanged = dated == saved.rules.filter { $0.dates != nil }
      return [
        "\(overtime.enabled)", String(format: "%g", overtime.weeklyThresholdHours),
        "\(overtime.retainSupplements)", ordinary.joined(separator: ";"), "\(dated.count)",
        "\(datedUnchanged)",
      ].joined(separator: "|")
    }

    private static func snapshot(for screen: String) -> WageSnapshot? {
      switch screen {
      case "overtime-simple":
        return snapshot(wage: 220, overtime: .disabled)
      case "overtime-rates":
        let weekdays = [1, 2, 3, 4, 5, 6]
        return snapshot(
          wage: 250,
          overtime: OvertimeConfig(
            enabled: true, weeklyThresholdHours: 37.5,
            rules: [
              OvertimeRule(
                days: weekdays, appliesOnHolidays: false, from: "00:00", to: "08:00", percent: 100),
              OvertimeRule(
                days: weekdays, appliesOnHolidays: false, from: "08:00", to: "21:00", percent: 50),
              OvertimeRule(
                days: weekdays, appliesOnHolidays: false, from: "21:00", to: "24:00", percent: 100),
              OvertimeRule(
                days: [7], appliesOnHolidays: true, from: "00:00", to: "24:00", percent: 100),
              OvertimeRule(
                days: Array(1...7), appliesOnHolidays: true, from: "00:00", to: "24:00",
                percent: 100),
            ]))
      default:
        guard
          let version = try? TariffCatalogueFixture.load().versions.first(where: {
            $0.tariff_type_id == "ks_ch4_375"
          })
        else { return nil }
        return snapshot(
          wage: version.rates["1"] ?? 0, overtime: version.effectiveOvertime,
          tariff: (version.tariff_type_id, version.supplements))
      }
    }

    private static func snapshot(
      wage: Double, overtime: OvertimeConfig,
      tariff: (id: String, supplements: SupplementRulesSnapshot)? = nil
    ) -> WageSnapshot {
      WageSnapshot(
        id: "design-overtime", user_id: "design-preview", from_date: nil, hourly_wage: wage,
        wage_level: tariff == nil ? nil : 1, tariff_type_id: tariff?.id,
        supplements: tariff?.supplements ?? SupplementRulesSnapshot(rules: []), overtime: overtime,
        tax_enabled: false, tax_percentage: nil, break_enabled: false, break_method: "none",
        break_threshold_hours: 5.5, break_deduction_minutes: 0, created_at: nil)
    }
  }
#endif
