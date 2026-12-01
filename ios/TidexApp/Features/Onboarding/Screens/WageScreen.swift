import SwiftUI
import UIKit

/// Screen for choosing wage type and selecting tariff level or custom rate
/// Used in post-auth onboarding and add-job setup
struct WageScreen: View {
  @Bindable var data: OnboardingData
  let onContinue: () -> Void
  var onBack: (() -> Void)?  // swiftlint:disable:this explicit_acl type_contents_order
  var topTrailingTitle: String?  // swiftlint:disable:this explicit_acl type_contents_order
  var onTopTrailingAction: (() -> Void)?  // swiftlint:disable:this explicit_acl type_contents_order
  /// Where the user is in a multi-step setup, shown above the title.
  var stepLabel: LocalizedStringResource?  // swiftlint:disable:this explicit_acl type_contents_order

  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var isLoadingTariffData = false
  @State private var tariffLoadFailed = false
  @State private var isKeyboardVisible = false

  private var showsTopBar: Bool {
    onBack != nil || topTrailingTitle != nil
  }

  private enum ScrollTarget: Hashable {
    case customWageContent
  }

  var body: some View {
    ZStack {
      Color.tidexBackground
        .ignoresSafeArea()

      VStack(spacing: 0) {
        scrollContent
        continueBar
      }
    }
    .onAppear {
      keepAgreementsInNorway()
      if !data.hasInitializedWageForLocale {
        // Initialize custom wage based on currency's wage range tier (only once)
        let currencyConfig = CurrencyConfig.get(data.currency)
        data.customHourlyWage = currencyConfig.wageRangeTier.defaultValue
        data.hasInitializedWageForLocale = true
      }

      // Load tariff data if not already loaded
      if data.availableTariffTypes.isEmpty {
        Task {
          await loadTariffData()
        }
      }
    }
    .onChange(of: ConnectivityMonitor.shared.isOnline) { _, isOnline in
      // Reload the tariff lists once the connection is back.
      if isOnline, tariffLoadFailed { Task { await loadTariffData() } }
    }
    .onChange(of: data.wageType) { _, newType in
      // Tariff uses kr (Norwegian krone) - reset currency when switching to tariff
      if newType == .tariff {
        data.currency = "kr"
        keepAgreementsInNorway()
      }
    }
    .onChange(of: data.currency) { oldCurrency, newCurrency in
      // When currency changes, check if wage range tier changed
      // If so, reset to the new tier's default value
      let oldTier = CurrencyConfig.get(oldCurrency).wageRangeTier
      let newTier = CurrencyConfig.get(newCurrency).wageRangeTier
      if oldTier != newTier {
        data.customHourlyWage = newTier.defaultValue
      }
    }
    .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification))
    { _ in
      withAnimation(.easeOut(duration: 0.18)) {
        isKeyboardVisible = true
      }
    }
    .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification))
    { _ in
      withAnimation(.easeOut(duration: 0.18)) {
        isKeyboardVisible = false
      }
    }
  }

  private var scrollContent: some View {
    ScrollViewReader { scrollProxy in
      ScrollView {
        VStack(spacing: 0) {
          // Top actions (if provided)
          if showsTopBar {
            WageTopBar(
              onBack: onBack, title: topTrailingTitle, onTitleAction: onTopTrailingAction)
          }

          Spacer()
            .frame(height: showsTopBar ? 24 : 60)

          header

          Spacer()
            .frame(height: 32)

          wageOptions

          // Bottom padding to account for fixed button
          Spacer()
            .frame(height: isKeyboardVisible ? 88 : 120)
        }
      }
      .scrollDismissesKeyboard(.interactively)
      .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidShowNotification))
      { _ in
        guard data.wageType == .custom else { return }
        scrollCustomWageInputIntoView(scrollProxy)
      }
    }
  }

  private var header: some View {
    VStack(spacing: Spacing.sm) {
      if let stepLabel {
        Text(stepLabel)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextMuted)
      }

      Text(
        isTariffAvailable
          ? LocalizedStringResource.onboardingWageTitle : .onboardingWageSimpleTitle
      )
      .font(.tidexScreenTitle)
      .foregroundStyle(Color.tidexTextPrimary)
      .multilineTextAlignment(.center)
      .accessibilityAddTraits(.isHeader)

      Text(.onboardingWageSubtitle)
        .font(.tidexBody)
        .foregroundStyle(Color.tidexTextSecondary)
        .multilineTextAlignment(.center)
    }
    .padding(.horizontal, Spacing.xl)
    .adaptiveContentWidth()
  }

  @ViewBuilder
  private var wageOptions: some View {
    // Tariffs are Norwegian and priced in kr, so other currencies only get an hourly wage.
    if isTariffAvailable {
      VStack(alignment: .leading, spacing: Spacing.sm) {
        wageTypeToggle

        Text(.onboardingWageTypeHelper)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextSecondary)
          .fixedSize(horizontal: false, vertical: true)
      }
      .padding(.horizontal, Spacing.lg)
      .adaptiveContentWidth()

      Spacer()
        .frame(height: 24)
    }

    // Content based on wage type
    Group {
      switch data.wageType {
      case .tariff:
        WageTariffSelector(data: data) { tariffTypeId in
          Task {
            await loadTariffVersion(for: tariffTypeId)
          }
        }

      case .custom:
        customWageContent
          .id(ScrollTarget.customWageContent)
      }
    }
    .padding(.horizontal, Spacing.lg)
    .adaptiveContentWidth()
  }

  /// Fixed continue button at bottom
  private var continueBar: some View {
    VStack(spacing: 0) {
      // Gradient fade
      LinearGradient(
        colors: [Color.tidexBackground.opacity(0), Color.tidexBackground],
        startPoint: .top,
        endPoint: .bottom
      )
      .frame(height: isKeyboardVisible ? 12 : 24)

      if let tariffContinueHint {
        TariffContinueHint(text: tariffContinueHint, isWarning: tariffLoadFailed)
      }

      OnboardingButton(
        title: isKeyboardVisible
          ? String(localized: .commonDone) : String(localized: .commonContinue),
        isEnabled: isKeyboardVisible || data.hasValidWageSelection,
        action: {
          if isKeyboardVisible {
            dismissKeyboard()
          } else {
            onContinue()
          }
        }
      )
      .padding(.horizontal, Spacing.lg)
      .adaptiveContentWidth()

      Spacer()
        .frame(height: isKeyboardVisible ? Spacing.md : Spacing.xl)
    }
    .background(Color.tidexBackground)
  }

  private func dismissKeyboard() {
    UIApplication.shared.sendAction(
      #selector(UIResponder.resignFirstResponder),
      to: nil,
      from: nil,
      for: nil
    )
  }

  private func scrollCustomWageInputIntoView(_ scrollProxy: ScrollViewProxy) {
    withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) {
      scrollProxy.scrollTo(ScrollTarget.customWageContent, anchor: .bottom)
    }
  }

  // MARK: - Wage Type Toggle

  private var isTariffAvailable: Bool {
    data.currency == "kr" && Locale.isNorwegianUser()
  }

  /// Saved progress can hold an agreement from before agreements were limited to Norway.
  private func keepAgreementsInNorway() {
    if data.wageType == .tariff, !isTariffAvailable { data.wageType = .custom }
  }

  @ViewBuilder
  private var wageTypeToggle: some View {
    HStack(spacing: Spacing.sm) {
      WageTypeButton(
        title: String(localized: .onboardingWageCustom),
        isSelected: data.wageType == .custom,
        isEnabled: true,
        action: {
          withAnimation(reduceMotion ? nil : .spring(response: 0.3, dampingFraction: 0.8)) {
            data.wageType = .custom
          }
        }
      )

      WageTypeButton(
        title: String(localized: .onboardingWageTariff),
        isSelected: data.wageType == .tariff,
        isEnabled: true,
        action: {
          withAnimation(reduceMotion ? nil : .spring(response: 0.3, dampingFraction: 0.8)) {
            data.wageType = .tariff
          }
        }
      )
    }
  }

  // MARK: - Custom Wage Content

  @ViewBuilder
  private var customWageContent: some View {
    VStack(spacing: Spacing.mlg) {
      // Currency selector
      CurrencySelector(selectedCurrency: $data.currency)

      // Wage slider
      OnboardingRateSlider(
        value: $data.customHourlyWage,
        currency: data.currency,
        style: .full
      )
    }
  }
}

extension WageScreen {
  // MARK: - Tariff Data Loading

  private func loadTariffData() async {
    isLoadingTariffData = true
    defer { isLoadingTariffData = false }

    do {
      // Load available tariff types
      let types = try await TariffVersionService.shared.getTariffTypes()
      await MainActor.run {
        data.availableTariffTypes = types

      }

      // Load latest version for the selected tariff type
      await loadTariffVersion(for: data.selectedTariffTypeId)
    } catch {
      tariffLoadFailed = true
    }
  }

  private func loadTariffVersion(for tariffTypeId: String) async {
    guard data.selectedTariffTypeId == tariffTypeId else { return }
    data.currentTariffVersion = nil
    guard !tariffTypeId.isEmpty else { return }
    do {
      let version = try await TariffVersionService.shared.getLatestTariffVersion(
        tariffType: tariffTypeId)
      guard data.selectedTariffTypeId == tariffTypeId else { return }
      await MainActor.run {
        data.currentTariffVersion = version
        if let version, version.rate(forLevel: data.selectedTariffLevel) == nil {
          data.selectedTariffLevel = 0
        }
      }
      tariffLoadFailed = version == nil
    } catch {
      guard data.selectedTariffTypeId == tariffTypeId else { return }
      tariffLoadFailed = true
    }
  }

  /// Says what is missing while tariff mode keeps Continue disabled.
  private var tariffContinueHint: LocalizedStringResource? {
    guard data.wageType == .tariff, !data.hasValidWageSelection, !isKeyboardVisible else {
      return nil
    }
    if tariffLoadFailed {
      return .tariffUnavailable
    }
    if isLoadingTariffData
      || (!data.selectedTariffTypeId.isEmpty && data.currentTariffVersion == nil)
    {
      return .onboardingWageTariffLoadingRates
    }
    if data.selectedTariffTypeId.isEmpty {
      return .onboardingWageTariffChooseAgreement
    }
    return .onboardingWageTariffChooseLevel
  }
}

#Preview {
  WageScreen(data: OnboardingData(), onContinue: {})
}
