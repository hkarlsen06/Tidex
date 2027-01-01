import SwiftUI
import os.log

private let logger = Logger(subsystem: "com.tidex.app", category: "WageEditorWageSection")

struct WageEditorWageSection: View {
  @Binding var draft: WageEditorDraft
  let date: Date
  let currency: String

  @State private var tariffTypes: [TariffType] = []
  @State private var tariffSelectionDraft: TariffSelection?
  @State private var shouldApplyTariffOvertime = false

  var body: some View {
    wageSourceSelector
      .task {
        await loadTariffTypes()
      }
      .task(id: tariffLookupID) {
        await loadTariffVersion(for: date)
      }
  }

  private var wageSourceSelector: some View {
    WageSourceSelector(
      usePreset: Binding(
        get: { draft.usePreset },
        set: {
          guard draft.usePreset != $0 else { return }
          draft.usePreset = $0
          draft.usesSavedTariffRates = false
        }
      ),
      wageLevel: Binding(
        get: { draft.wageLevel },
        set: {
          guard draft.wageLevel != $0 else { return }
          draft.wageLevel = $0
          draft.usesSavedTariffRates = false
        }
      ),
      customWage: $draft.customWage,
      currency: currency,
      showTariffOption: draft.canUseTariff,
      tariffVersion: draft.tariffVersion,
      savedTariffRate: draft.usesSavedTariffRates ? draft.savedTableRate : nil,
      selectorFooterContent: draft.canUseTariff && draft.usePreset
        ? AnyView(tariffVersionIndicator)
        : nil,
      selectorDetailsContent: draft.canUseTariff && draft.usePreset
        ? AnyView(
          VStack(alignment: .leading, spacing: Spacing.sm) {
            TariffCalculationCoverage(overtime: draft.overtimeConfig)
            if let tariffVersion = draft.tariffVersion {
              TariffSourceDetails(version: tariffVersion)
            }
          }) : nil,
      agreementWage: draft.tableRate.map { ($0, draft.hourlyWage) },
      onAgreementWageChange: { draft.setAgreementWage($0) },
      onAgreementWageReset: { draft.resetWageAddition() }
    )
  }

  private var tariffLookupID: String {
    "\(draft.tariffTypeId ?? ""): \(date.toISODateString())"
  }

  private func loadTariffTypes() async {
    guard draft.canUseTariff else { return }
    do {
      let types = try await TariffVersionService.shared.getTariffTypes()
      tariffTypes = types
    } catch {
      logger.error("Failed to load tariff types: \(error.localizedDescription)")
    }
  }

  private func loadTariffVersion(for date: Date) async {
    guard draft.canUseTariff, let typeId = draft.tariffTypeId else { return }

    draft.isLoadingTariff = true
    draft.tariffVersion = nil
    defer {
      if !Task.isCancelled { draft.isLoadingTariff = false }
    }

    let isoDate = date.toISODateString()
    do {
      let version = try await TariffVersionService.shared.getTariffVersionForDate(
        tariffType: typeId,
        date: isoDate
      )
      guard !Task.isCancelled, draft.tariffTypeId == typeId,
        self.date.toISODateString() == isoDate
      else { return }
      draft.tariffVersion = version
      if !draft.usesSavedTariffRates, let version, version.rate(forLevel: draft.wageLevel) == nil {
        draft.wageLevel = 0
      }
      draft.applyTariffOvertimeDefault(force: shouldApplyTariffOvertime)
      shouldApplyTariffOvertime = false
    } catch {
      guard !Task.isCancelled else { return }
      logger.error("Failed to load tariff version for date: \(error.localizedDescription)")
    }
  }

  @ViewBuilder
  private var tariffVersionIndicator: some View {
    VStack(alignment: .leading, spacing: Spacing.xxs) {
      if !tariffTypes.isEmpty {
        tariffTypePicker
      }

      if draft.isLoadingTariff {
        ProgressView()
          .frame(maxWidth: .infinity, alignment: .leading)
      }

      tariffRatesStatus
        .labelInset(CornerRadius.lg)
    }
  }

  private var tariffTypePicker: some View {
    TariffSetupSelector(
      types: tariffTypes, selectedTypeID: draft.tariffTypeId, draft: $tariffSelectionDraft
    ) { id, previousID in
      let previous = tariffTypes.first { $0.id == previousID }
      let next = tariffTypes.first { $0.id == id }
      if id != draft.tariffTypeId { draft.resetWageAddition() }
      draft.tariffTypeId = id
      draft.tariffVersion = nil
      draft.isLoadingTariff = false
      if id != nil, !TariffSelection.canPreserveCategory(from: previous, to: next) {
        draft.wageLevel = 0
      }
      draft.usesSavedTariffRates = false
      shouldApplyTariffOvertime = true
    }
  }

  @ViewBuilder
  private var tariffRatesStatus: some View {
    if draft.usesSavedTariffRates {
      Text(.settingsPayEditorSavedTariff)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextSecondary)
      Button(String(localized: .settingsPayEditorRefreshTariff)) {
        draft.usesSavedTariffRates = false
        draft.applyTariffOvertimeDefault(force: true)
      }
      .disabled(
        draft.isLoadingTariff || draft.tariffVersion?.rate(forLevel: draft.wageLevel) == nil)
    } else if !draft.isLoadingTariff, draft.tariffTypeId != nil, draft.tariffVersion == nil {
      Text(.settingsPayEditorTariffUnavailable)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexWarning)
      Button(String(localized: .commonRetry)) {
        Task {
          await loadTariffTypes()
          await loadTariffVersion(for: date)
        }
      }
    }
  }
}
