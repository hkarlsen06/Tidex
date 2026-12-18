import SwiftUI

/// Above a disabled Continue, says what the tariff choice still needs.
struct TariffContinueHint: View {
  let text: LocalizedStringResource
  let isWarning: Bool

  var body: some View {
    Text(text)
      .font(.tidexFootnote)
      .foregroundStyle(isWarning ? Color.tidexWarning : Color.tidexTextSecondary)
      .multilineTextAlignment(.center)
      .fixedSize(horizontal: false, vertical: true)
      .padding(.horizontal, Spacing.lg)
      .padding(.bottom, Spacing.sm)
      .adaptiveContentWidth()
  }
}

/// Tariff type menu and tariff level list for the wage screen.
struct WageTariffSelector: View {
  @Bindable var data: OnboardingData
  /// Called after the user picks a different tariff type so the caller can load its version.
  let onTariffTypeChanged: (String) -> Void

  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  /// Tariff levels to display - from version if available, otherwise static fallback
  private var tariffLevels: [TariffLevel] {
    if let version = data.currentTariffVersion {
      return TariffLevel.from(tariffVersion: version)
    }
    return []
  }

  /// The agreement's rate for the chosen level, which the user can raise to their own wage.
  @ViewBuilder private var agreementWageField: some View {
    if let tableRate = data.resolvedTariffRate {
      AgreementWageField(
        tableRate: tableRate, wage: data.resolvedHourlyWage, currency: data.currency,
        onWageChange: {
          data.tariffWageAddition = AgreementWage.addition(wage: $0, tableRate: tableRate)
        },
        onReset: { data.tariffWageAddition = 0 })
    }
  }

  var body: some View {
    VStack(spacing: Spacing.md) {
      if !data.availableTariffTypes.isEmpty {
        TariffSetupSelector(
          types: data.availableTariffTypes, selectedTypeID: data.selectedTariffTypeId,
          draft: $data.tariffSelectionDraft
        ) {
          id, previousID in
          let previous = data.availableTariffTypes.first { $0.id == previousID }
          let next = data.availableTariffTypes.first { $0.id == id }
          // Another agreement has another table, so the user's own wage starts over.
          if (id ?? "") != data.selectedTariffTypeId { data.tariffWageAddition = 0 }
          data.selectedTariffTypeId = id ?? ""
          data.currentTariffVersion = nil
          if let id {
            if !TariffSelection.canPreserveCategory(from: previous, to: next) {
              data.selectedTariffLevel = 0
            }
            onTariffTypeChanged(id)
          }
        }
      }

      if !tariffLevels.isEmpty {
        TariffCategorySelector(levels: tariffLevels, selectedLevel: $data.selectedTariffLevel)
      }
      agreementWageField
      if let version = data.currentTariffVersion {
        TariffCalculationCoverage(overtime: version.effectiveOvertime)
        TariffSourceDetails(version: version)
      }
    }
  }
}

struct SetupTopBar: View {
  let onBack: (() -> Void)?
  var title: String?
  var onTitleAction: (() -> Void)?

  var body: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: Spacing.sm) {
        backButton
        Spacer(minLength: 0)
        trailingButton
      }
      VStack(alignment: .leading, spacing: Spacing.xxs) {
        backButton
        trailingButton
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .tidexContainerMargins()
    .padding(.top, Spacing.sm)
    .adaptiveContentWidth()
  }

  @ViewBuilder
  private var backButton: some View {
    if let onBack {
      Button {
        Haptics.play(.light)
        onBack()
      } label: {
        HStack(spacing: Spacing.xxs) {
          Image(systemName: "chevron.backward")
            .font(.tidexButton)
            .accessibilityHidden(true)
          Text(.commonBack)
            .font(.tidexBody)
        }
        .foregroundStyle(Color.tidexBlueText)
        .frame(minHeight: 44)
        .contentShape(Rectangle())
      }
      .buttonStyle(TidexPressStyle())
    }
  }

  @ViewBuilder
  private var trailingButton: some View {
    if let title, let onTitleAction {
      Button(action: onTitleAction) {
        Text(title)
          .font(.tidexBodyMedium)
          .foregroundStyle(Color.tidexBlueText)
          .multilineTextAlignment(.center)
          .padding(.horizontal, Spacing.md)
          .padding(.vertical, Spacing.xs)
          .frame(minHeight: 44)
          .background(Color.tidexSurfacePrimary, in: Capsule())
          .overlay { Capsule().strokeBorder(Color.tidexSeparator, lineWidth: 1) }
          .contentShape(Capsule())
      }
      .buttonStyle(TidexPressStyle())
    }
  }
}
