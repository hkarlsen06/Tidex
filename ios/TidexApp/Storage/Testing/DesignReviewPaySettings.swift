#if DEBUG
  import SwiftUI

  struct DesignReviewPaySettings: View {
    enum Screen {
      case history, tariffTaxEditor, whatChanged, newChange, editChange, payoutChange
    }

    let screen: Screen

    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @State private var date = Self.today
    @State private var presentation: PaySettingsPresentation?
    @State private var saved = ""
    @State private var payday = PaydayTimeline(payrollDay: 15, history: [])
    private static let today = Date.fromISODateString("2026-11-15") ?? .now

    var body: some View {
      if !saved.isEmpty, screen != .history {
        savedResult
      } else {
        switch screen {
        case .history: history
        case .tariffTaxEditor: tariffTaxEditor
        case .whatChanged:
          PayChangeChecklistSheet(
            items: PayChangeItem.items(usesAgreement: true), onContinue: { _ in }, onCancel: {})
        case .newChange: sheet(.editor(.change([.wage, .tax], from: Self.today)), entries: [])
        case .editChange: sheet(.editor(.correct(Self.snapshots[0])), entries: [])
        case .payoutChange:
          sheet(.editor(.change([.payday, .payPeriod], from: Self.today)), entries: [])
        }
      }
    }

    private var tariffTaxEditor: some View {
      WageSnapshotEditorSheet(
        route: .change([.tax], from: date),
        snapshots: [Self.savedTariffSnapshot], schedule: schedule,
        today: Self.today,
        onSave: { change in
          guard let snapshot = change.snapshot,
            case .create(let input) = Self.plannedWrites(
              snapshot.target, snapshot.settings, [Self.savedTariffSnapshot]
            ).first
          else { return false }
          saved = "\(input.hourlyWage)|\(input.supplements.rules.count)|\(input.taxEnabled)"
          return true
        }, onCancel: {})
    }

    private var savedResult: some View {
      Text(verbatim: saved).accessibilityIdentifier("pay-history.saved-result")
    }

    private var history: some View {
      let snapshots = Self.snapshots
      let entries = WageTimelineProcessor.processSnapshots(
        snapshots, locale: .appLocale, currency: "kr", today: Self.today)
      return NavigationStack {
        ScrollView {
          VStack(spacing: Spacing.lg) {
            CurrentPayCard(
              date: $date, snapshots: snapshots, currency: "kr", schedule: schedule,
              halfTaxMonth: 12, today: Self.today, onOpen: { presentation = .setup($0) },
              onAddChange: { presentation = .whatChanged })
            WageHistoryTimelineView(
              items: PayHistoryItem.merged(
                wage: entries, payday: payday.changes(periods: .always(.calendarMonth)),
                today: Self.today.toISODateString()),
              currency: "kr", onSelect: { presentation = .entry($0) },
              onSelectPayday: { presentation = .paydayChange($0) })
            if !saved.isEmpty {
              savedResult
            }
          }
          .padding(.vertical, Spacing.md)
          .tidexContainerMargins()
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
      case .whatChanged:
        PayChangeChecklistSheet(
          items: PayChangeItem.items(usesAgreement: false),
          onContinue: { self.presentation = .editor(.change($0, from: Self.today)) },
          onCancel: { self.presentation = nil })
      case .setup(let item):
        setupSheet(item)
      case .editor(let route):
        editor(route)
      case .entry(let snapshot):
        if let entry = entries.first(where: { $0.id == snapshot.id }) {
          WageEntryDetailSheet(
            entry: entry, currency: "kr", shiftCount: 4,
            onCorrect: { self.presentation = .editor(.correct(snapshot)) }, onDelete: {},
            onClose: { self.presentation = nil })
        }
      case .correctPayday(let change):
        PaydayCorrectionSheet(
          timeline: payday, periods: .always(.calendarMonth), today: Self.today, correcting: change,
          onSave: { edit in
            payday = edit(schedule)
            self.presentation = nil
            return true
          }, onCancel: { self.presentation = nil })
      case .paydayChange(let change):
        PaydayChangeDetailSheet(
          change: change,
          schedule: schedule,
          through: payday.lastDay(of: change, periods: .always(.calendarMonth)),
          onEdit: { self.presentation = .correctPayday(change) },
          onRemove: {
            payday = payday.removing(change)
            self.presentation = nil
          }, onClose: { self.presentation = nil })
      }
    }

    private func setupSheet(_ item: PayChangeItem) -> some View {
      PaySetupSheet(
        item: item, date: date, today: Self.today, snapshots: Self.snapshots,
        schedule: schedule, currency: "kr", halfTaxMonth: 12,
        onChange: {
          let changed = item.changing(usesAgreement: false, paidBiweekly: false)
          presentation = .editor(.change([changed], from: Self.today))
        }, onClose: { presentation = nil })
    }

    private func editor(_ route: WageEditorRoute) -> some View {
      WageSnapshotEditorSheet(
        route: route, snapshots: Self.snapshots, schedule: schedule,
        halfTaxMonth: HalfTaxMonthSetting(month: 12) { _ in true }, shiftCount: { _ in 4 },
        today: Self.today,
        onSave: { change in
          saved = Self.describe(change, over: schedule)
          if let edit = change.payday { payday = edit(schedule) }
          presentation = nil
          return true
        }, onCancel: { presentation = nil })
    }

    private var schedule: PayoutSchedule {
      PayoutSchedule(
        periods: .always(.calendarMonth), payrollDay: payday.payrollDay,
        paydayHistory: payday.history)
    }

    private static func plannedWrites(
      _ target: WageChangeTarget, _ settings: WageSnapshotEditorInput, _ snapshots: [WageSnapshot]
    ) -> [WageSnapshotWrite] {
      (try? WageChangePlanner.writes(for: target, settings: settings, in: snapshots)) ?? []
    }

    /// Snapshot writes, then "payday|<day>|<last old window ends>" and "period|<period>|<after>".
    private static func describe(_ change: PayChange, over schedule: PayoutSchedule) -> String {
      var parts =
        change.snapshot.map {
          plannedWrites($0.target, $0.settings, snapshots).map(describe)
        } ?? []
      if let payday = change.payday?(schedule) {
        parts.append(
          "payday|\(payday.payrollDay)|"
            + payday.history.map(\.lastWindowEnd).joined(separator: ","))
      }
      if let period = change.payPeriod {
        parts.append(
          "period|\(period.period)|\(period.afterWindowEnding ?? "all")")
      }
      return parts.joined(separator: ";")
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
