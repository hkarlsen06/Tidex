import SwiftUI

/// Screen for naming and coloring the first job created during onboarding.
struct JobBasicsOnboardingScreen: View {
  @Bindable var data: OnboardingData
  let onContinue: () -> Void
  var onBack: (() -> Void)?  // swiftlint:disable:this explicit_acl

  @FocusState private var isJobNameFocused: Bool

  private var trimmedJobName: String {
    data.jobName.trimmingCharacters(in: .whitespacesAndNewlines)
  }

  private var canContinue: Bool {
    !trimmedJobName.isEmpty
  }

  private var headerTopSpacing: CGFloat {
    onBack != nil ? Spacing.md : Spacing.huge
  }

  var body: some View {
    ZStack {
      Color.tidexBackground
        .ignoresSafeArea()

      VStack(spacing: 0) {
        if let onBack { SetupTopBar(onBack: onBack) }
        scrollArea
        // Stays above the keyboard. The color is optional, so typing a name and tapping
        // Continue is enough.
        continueBar
      }
    }
    .onAppear {
      if data.jobColor == nil {
        data.jobColor = OnboardingData.defaultJobColor
      }
      if trimmedJobName.isEmpty {
        isJobNameFocused = true
      }
    }
  }

  private var scrollArea: some View {
    GeometryReader { geometry in
      ScrollView {
        VStack(spacing: 0) {
          Spacer()
            .frame(height: headerTopSpacing)

          header

          Spacer(minLength: Spacing.xl)

          form

          Spacer()
            .frame(height: Spacing.md)
        }
        .frame(minHeight: geometry.size.height, alignment: .top)
      }
      .scrollDismissesKeyboard(.interactively)
    }
  }

  private var header: some View {
    VStack(spacing: Spacing.sm) {
      Text(.onboardingPostAuthStep(1, 2))
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextMuted)

      Text(.onboardingJobBasicsTitle)
        .font(.tidexScreenTitle)
        .foregroundStyle(Color.tidexTextPrimary)
        .multilineTextAlignment(.center)
        .accessibilityAddTraits(.isHeader)

      Text(.onboardingJobBasicsSubtitle)
        .font(.tidexBody)
        .foregroundStyle(Color.tidexTextSecondary)
        .multilineTextAlignment(.center)
    }
    .frame(maxWidth: .infinity)
    .padding(.horizontal, Spacing.xl)
    .adaptiveContentWidth()
  }

  private var form: some View {
    VStack(alignment: .leading, spacing: Spacing.lg) {
      jobNameField

      VStack(alignment: .leading, spacing: Spacing.xs) {
        Text(.settingsPayAddJobColorLabel)
          .font(.tidexLabel)
          .foregroundStyle(Color.tidexTextSecondary)
          .labelInset(CornerRadius.lg)

        WorkplaceColorGrid(
          selectedHex: data.jobColor ?? OnboardingData.defaultJobColor
        ) { hex in
          data.jobColor = hex
        }
      }
    }
    .tidexContainerMargins()
    .adaptiveContentWidth()
  }

  private var continueBar: some View {
    OnboardingButton(
      title: String(localized: .commonContinue),
      isEnabled: canContinue,
      action: continueIfReady
    )
    .setupActionBar(compact: isJobNameFocused)
  }

  private var jobNameField: some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      Text(.settingsPayAddJobName)
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextSecondary)
        .labelInset(CornerRadius.lg)

      TextField(
        "",
        text: $data.jobName,
        prompt: Text(
          String(localized: .onboardingJobBasicsNamePlaceholder)
        )
        .foregroundStyle(Color.tidexTextMuted)
      )
      .accessibilityLabel(Text(.settingsPayAddJobName))
      .font(.tidexBody)
      .foregroundStyle(Color.tidexTextPrimary)
      .textInputAutocapitalization(.words)
      .submitLabel(.done)
      .focused($isJobNameFocused)
      .padding(.horizontal, Spacing.md)
      .padding(.vertical, Spacing.sm)
      .frame(minHeight: Spacing.buttonHeight)
      .background(Color.tidexSurfacePrimary, in: .rect(cornerRadius: CornerRadius.field))
      .tidexFieldOutline(isFocused: isJobNameFocused)
      .contentShape(Rectangle())
      .onSubmit {
        isJobNameFocused = false
      }
    }
  }

  private func continueIfReady() {
    guard canContinue else { return }
    data.jobName = trimmedJobName
    onContinue()
  }
}

#Preview {
  JobBasicsOnboardingScreen(
    data: OnboardingData(),
    onContinue: {}
  )
}
