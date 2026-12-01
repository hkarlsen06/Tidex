#if DEBUG
  import SwiftUI

  struct DesignReviewPaySettings: View {
    let showsEditorAlone: Bool

    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @State private var date = Self.today
    @State private var presentation: PaySettingsPresentation?
    @State private var saved = ""
    @State private var payday = PaydayTimeline(payrollDay: 15, history: [])
    private static let today = Date.fromISODateString("2026-11-15") ?? .now

    var body: some View {
      if !saved.isEmpty, showsEditorAlone {
        savedResult
      } else if showsEditorAlone {
        WageSnapshotEditorSheet(
          route: .change(.tax, from: date),
          snapshots: [Self.savedTariffSnapshot], schedule: schedule, today: Self.today,
          onSave: { target, settings in
            let writes = Self.plannedWrites(target, settings, [Self.savedTariffSnapshot])
            guard case .create(let input) = writes.first else { return false }
            saved = "\(input.hourlyWage)|\(input.supplements.rules.count)|\(input.taxEnabled)"
            return true
          }, onCancel: {})
      } else {
        screen
      }
    }

    private var savedResult: some View {
      Text(verbatim: saved).accessibilityIdentifier("pay-history.saved-result")
    }

    private var screen: some View {
      let snapshots = Self.snapshots
      let entries = WageTimelineProcessor.processSnapshots(
        snapshots, locale: .appLocale, currency: "kr", today: Self.today)
      let context = PaySettingsContext(
        workDate: date, snapshots: snapshots, schedule: schedule, halfTaxMonth: 12)
      return NavigationStack {
        ScrollView {
          VStack(spacing: Spacing.lg) {
            CurrentPayCard(
              date: $date, snapshots: snapshots, currency: "kr", schedule: schedule,
              halfTaxMonth: 12, today: Self.today,
              onEdit: {
                let today = PaySettingsContext(
                  workDate: Self.today, snapshots: snapshots, schedule: schedule, halfTaxMonth: 12)
                presentation = .editor(.currentPayRow($0, shown: context, today: today))
              },
              onEditPayday: { presentation = .changePayday })
            AddPayChangeButton(
              onSelect: { presentation = .editor(.change($0, from: Self.today)) },
              onSelectPayday: { presentation = .changePayday })
            WageHistoryTimelineView(
              items: PayHistoryItem.merged(
                wage: entries, payday: payday.changes(period: .calendarMonth),
                today: Self.today.toISODateString()),
              currency: "kr", onSelect: { presentation = .entry($0) },
              onSelectPayday: { presentation = .paydayChange($0) })
            if !saved.isEmpty {
              savedResult
            }
          }
          .padding(Spacing.md)
          .adaptiveContentWidth()
        }
        .background(Color.tidexBackground)
        .navigationTitle(String(localized: .settingsPayTitle))
        .navigationBarTitleDisplayMode(.inline)
      }
      .sheet(item: $presentation) { presentation in
        sheet(presentation, entries: entries)
          .dynamicTypeSize(dynamicTypeSize)
      }
    }

    @ViewBuilder
    private func sheet(_ presentation: PaySettingsPresentation, entries: [WageTimelineEntry])
      -> some View
    {
      switch presentation {
      case .editor(let route):
        WageSnapshotEditorSheet(
          route: route, snapshots: Self.snapshots, schedule: schedule, today: Self.today,
          halfTaxMonth: HalfTaxMonthSetting(month: 12) { _ in true }, shiftCount: { _ in 4 },
          onSave: { target, settings in
            saved = Self.plannedWrites(target, settings, Self.snapshots)
              .map(Self.describe).joined(separator: ";")
            self.presentation = nil
            return true
          }, onCancel: { self.presentation = nil })
      case .entry(let snapshot):
        if let entry = entries.first(where: { $0.id == snapshot.id }) {
          WageEntryDetailSheet(
            entry: entry, currency: "kr", shiftCount: 4,
            onCorrect: { self.presentation = .editor(.correct(snapshot)) }, onDelete: {},
            onClose: { self.presentation = nil })
        }
      case .changePayday:
        PaydayChangeSheet(
          timeline: payday, period: .calendarMonth, today: Self.today,
          onSave: { timeline in
            payday = timeline
            self.presentation = nil
            return true
          }, onCancel: { self.presentation = nil })
      case .paydayChange(let change):
        PaydayChangeDetailSheet(
          change: change,
          schedule: schedule,
          through: payday.lastDay(of: change, period: .calendarMonth),
          onRemove: {
            payday = payday.removing(change)
            self.presentation = nil
          }, onClose: { self.presentation = nil })
      }
    }

    private var schedule: PayoutSchedule {
      PayoutSchedule(
        period: .calendarMonth, payrollDay: payday.payrollDay, paydayHistory: payday.history)
    }

    private static func plannedWrites(
      _ target: WageChangeTarget, _ settings: WageSnapshotEditorInput, _ snapshots: [WageSnapshot]
    ) -> [WageSnapshotWrite] {
      (try? WageChangePlanner.writes(for: target, settings: settings, in: snapshots)) ?? []
    }

    private static func describe(_ write: WageSnapshotWrite) -> String {
      let (kind, input) =
        switch write {
        case .create(let input): ("create", input)
        case .update(let id, let input): ("update:\(id)", input)
        }
      let start = input.fromDate?.toISODateString() ?? "baseline"
      return "\(kind)|\(input.hourlyWage)|\(start)|\(input.taxPercentage)"
    }

    private static var snapshots: [WageSnapshot] {
      [
        snapshot(id: "future", date: "2026-12-01", wage: 250, tax: 30),
        snapshot(id: "baseline", date: nil, wage: 200, tax: 20),
      ]
    }

    private static var savedTariffSnapshot: WageSnapshot {
      WageSnapshot(
        id: "saved-tariff", user_id: "design-preview", from_date: nil,
        hourly_wage: 184.12, wage_level: 1, tariff_type_id: "hk_retail",
        supplements: SupplementRulesSnapshot(rules: [
          SupplementRule(days: [1, 2, 3, 4, 5], from: "18:00", to: "21:00", rate: 11.25)
        ]), tax_enabled: false, tax_percentage: 20, break_enabled: false,
        break_method: "proportional", break_threshold_hours: 5.5,
        break_deduction_minutes: 30, created_at: nil)
    }

    private static func snapshot(id: String, date: String?, wage: Double, tax: Double)
      -> WageSnapshot
    {
      WageSnapshot(
        id: id, user_id: "design-preview", job_id: "pay-review", from_date: date,
        hourly_wage: wage, wage_level: nil, tariff_type_id: nil,
        supplements: SupplementRulesSnapshot(rules: []), tax_enabled: true, tax_percentage: tax,
        break_enabled: true, break_method: "proportional", break_threshold_hours: 5.5,
        break_deduction_minutes: 30, created_at: nil)
    }
  }
#endif
