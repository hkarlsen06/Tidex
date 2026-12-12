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

// MARK: - Wage Type Button

struct WageTypeButton: View {
  let title: String
  let isSelected: Bool
  let isEnabled: Bool
  let action: () -> Void
  var onDisabledTap: (() -> Void)?

  var body: some View {
    Button(action: {
      guard isEnabled else {
        Haptics.play(.warning)
        onDisabledTap?()
        return
      }
      Haptics.play(.light)
      action()
    }) {
      Text(title)
        .font(.tidexButton)
        .foregroundStyle(textColor)
        .multilineTextAlignment(.center)
        .padding(.horizontal, Spacing.xs)
        .padding(.vertical, Spacing.xs)
        .frame(maxWidth: .infinity, minHeight: Spacing.buttonHeight)
        .background(backgroundColor)
        .clipShape(RoundedRectangle(cornerRadius: CornerRadius.lg, style: .continuous))
        .overlay(
          RoundedRectangle(cornerRadius: CornerRadius.lg, style: .continuous)
            .stroke(borderColor, lineWidth: 1)
        )
    }
    .buttonStyle(TidexPressStyle())
    .opacity(isEnabled ? 1 : 0.55)
    .accessibilityAddTraits(isSelected ? .isSelected : [])
  }

  private var textColor: Color {
    if isSelected {
      return isEnabled ? .tidexTextOnBrand : .tidexTextMuted
    }
    return isEnabled ? .tidexTextSecondary : .tidexTextMuted
  }

  private var backgroundColor: Color {
    if isSelected {
      return isEnabled ? .tidexBrandPrimary : .tidexSurfaceSecondary
    }
    return .tidexSurfaceSecondary
  }

  private var borderColor: Color {
    if isSelected {
      return isEnabled ? .clear : .tidexBorder
    }
    return .tidexBorder
  }
}

// MARK: - Tariff Level Row
