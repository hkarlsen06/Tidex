import SwiftUI
import UIKit

struct AddJobSetupInput {
  let existingJobSetup: ExistingJobSetupInput?
  let name: String
  let color: String?
  let currency: String
  let payrollDay: Int
  let baselineSnapshot: JobBaselineSnapshotInput
}

struct ExistingJobSetupInput {
  let id: String
  let name: String
  let color: String?
}

struct AddJobSheet: View {
  private enum Step {
    case jobDetails
    case wage
    case supplements
    case deductions
  }

  @Environment(\.dismiss) private var dismiss

  let initialCurrency: String
  let prefilledBasicJob: Job?
  let setupDismissTitle: String
  let onSaveBasics: ((AddJobBasicsInput) async -> Job?)?
  let onSave: (AddJobSetupInput) async -> Bool

  @State private var step: Step = .jobDetails
  @State private var onboardingData = OnboardingData()
  @State private var savedBasicJob: Job?

  @State private var name = ""
  @State private var selectedColorHex = OnboardingData.defaultJobColor
  @State private var payrollDay: Int
  @State private var showingPaydayInput = false
  @State private var paydayInputText = ""
  @FocusState private var isPaydayInputFocused: Bool
  @FocusState private var isNameFocused: Bool
  @State private var isSaving = false
  @State private var validationError: String?
  @State private var showSaveError = false

  init(
    initialCurrency: String,
    initialPayrollDay: Int = 15,
    prefilledBasicJob: Job? = nil,
    setupDismissTitle: String = String(localized: .commonCancel),
    onSaveBasics: ((AddJobBasicsInput) async -> Job?)? = nil,
    onSave: @escaping (AddJobSetupInput) async -> Bool
  ) {
    self.initialCurrency = initialCurrency
    self.prefilledBasicJob = prefilledBasicJob
    self.setupDismissTitle = setupDismissTitle
    self.onSaveBasics = onSaveBasics
    self.onSave = onSave
    _savedBasicJob = State(initialValue: prefilledBasicJob)
    _name = State(initialValue: prefilledBasicJob?.name ?? "")
    _payrollDay = State(initialValue: prefilledBasicJob?.payroll_day ?? initialPayrollDay)
  }

  var body: some View {
    ZStack {
      switch step {
      case .jobDetails:
        jobDetailsStep

      case .wage:
        wageStep

      case .supplements:
        supplementsStep

      case .deductions:
        SettingsAccordionScreen(
          data: onboardingData,
          onContinue: { Task { await submit() } },
          onBack: { step = onboardingData.wageType == .custom ? .supplements : .wage },
          topTrailingTitle: dismissTitle,
          onTopTrailingAction: { dismiss() },
          continueTitle: String(localized: .commonSave)
        )
      }
    }
    .loading(isSaving, message: String(localized: .commonLoading))
    .onAppear {
      onboardingData.currency =
        prefilledBasicJob?.currency ?? initialCurrency
      onboardingData.payrollDay = payrollDay
      if let color = prefilledBasicJob?.color {
        selectedColorHex = color
      }
    }
    .alert(String(localized: .commonError), isPresented: $showSaveError) {
      Button(String(localized: .commonOk), role: .cancel) {}
    } message: {
      Text(.settingsPayErrorSaveFailed)
    }
    .interactiveDismissDisabled(isSaving)
    // Steps replace each other in place, so tell VoiceOver the screen changed.
    .onChange(of: step) { _, _ in
      AccessibilityNotification.ScreenChanged().post()
    }
  }

}

extension AddJobSheet {
  private var jobDetailsStep: some View {
    AddJobStepPage(
      icon: "building.2",
      iconTint: WorkplaceColor.hexToUIColor(selectedColorHex).map { Color(uiColor: $0) }
        ?? .tidexBlueText,
      title: .settingsPayAddJobCta,
      continueTitle: String(localized: .commonContinue),
      isContinueEnabled: !isSaving && !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
      validationError: validationError,
      isContinueHidden: isNameFocused || isPaydayInputFocused,
      onContinue: { Task { await goToWageSetup() } }
    ) {
      HStack {
        Button(dismissTitle) {
          dismiss()
        }
        .font(.tidexBody)
        .foregroundStyle(Color.tidexBlueText)
        .disabled(isSaving)
        Spacer()
      }
    } cards: {
      jobNameCard
      colorCard
      CurrencySelector(
        selectedCurrency: $onboardingData.currency,
        isLocked: savedBasicJob != nil
      )
      .addJobCardChrome()
      payDetailsCard
    }
  }

  private var jobNameCard: some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      Text(.settingsPayAddJobName)
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextSecondary)

      nameField(text: $name)
    }
    // The card is the field here, but its text keeps the line of the cards below.
    .labelInset(CornerRadius.lg)
    .addJobCardChrome()
    .tidexFieldOutline(
      isFocused: isNameFocused, hasError: validationError != nil, cornerRadius: CornerRadius.xxl)
  }

  /// Return closes the keyboard so the color and payday cards show before Continue does.
  private func nameField(text: Binding<String>) -> some View {
    TextField(tidexPrompt: String(localized: .onboardingJobBasicsNamePlaceholder), text: text)
      .accessibilityLabel(Text(.settingsPayAddJobName))
      .textInputAutocapitalization(.words)
      .submitLabel(.done)
      .focused($isNameFocused)
      .frame(minHeight: 44)
      .onSubmit { isNameFocused = false }
      .foregroundStyle(Color.tidexTextPrimary)
  }

  private var colorCard: some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      Text(.settingsPayAddJobColorLabel)
        .font(.tidexLabel)
        .foregroundStyle(Color.tidexTextSecondary)
        .labelInset(CornerRadius.lg)

      WorkplaceColorGrid(selectedHex: selectedColorHex) { selectedColorHex = $0 }
    }
    .addJobCardChrome()
  }

  private var payDetailsCard: some View {
    AddJobPayDetailsCard(
      payrollDay: $payrollDay,
      showingPaydayInput: $showingPaydayInput,
      paydayInputText: $paydayInputText,
      isPaydayInputFocused: $isPaydayInputFocused,
      onApplyPaydayInput: applyPaydayInput
    )
  }

  private var wageStep: some View {
    WageScreen(
      data: onboardingData,
      onContinue: {
        if onboardingData.wageType == .custom {
          step = .supplements
        } else {
          step = .deductions
        }
      },
      onBack: { step = .jobDetails },
      topTrailingTitle: dismissTitle,
      onTopTrailingAction: {
        dismiss()
      },
      offersCurrency: false
    )
  }

  private var supplementsStep: some View {
    SupplementsScreen(
      data: onboardingData,
      onContinue: { step = .deductions },
      onBack: { step = .wage },
      topTrailingTitle: dismissTitle,
      onTopTrailingAction: { dismiss() }
    )
  }

  private var dismissTitle: String {
    savedBasicJob == nil ? String(localized: .commonCancel) : setupDismissTitle
  }

  private func goToWageSetup() async {
    validationError = nil

    if showingPaydayInput {
      applyPaydayInput()
    }

    let trimmedName = name.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmedName.isEmpty else {
      validationError = String(localized: .settingsPayAddJobErrorName)
      return
    }

    onboardingData.payrollDay = payrollDay
    guard savedBasicJob == nil, let onSaveBasics else {
      step = .wage
      return
    }

    isSaving = true
    let createdJob = await onSaveBasics(
      AddJobBasicsInput(
        name: trimmedName,
        color: selectedColorHex,
        currency: resolvedCurrency,
        payrollDay: payrollDay
      ))
    isSaving = false

    guard let createdJob else {
      showSaveError = !Task.isCancelled
      return
    }

    savedBasicJob = createdJob
    step = .wage
  }

  private func applyPaydayInput() {
    if let parsed = Int(paydayInputText) {
      payrollDay = min(max(parsed, 1), 31)
    }
    showingPaydayInput = false
    isPaydayInputFocused = false
  }

  /// Checks the job name. When it is empty, this shows its page with an error and returns nil.
  private func validatedSetup() -> (name: String, existingJobSetup: ExistingJobSetupInput?)? {
    let trimmedName = name.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmedName.isEmpty else {
      step = .jobDetails
      validationError = String(localized: .settingsPayAddJobErrorName)
      return nil
    }
    let existingJobSetup = savedBasicJob.map {
      ExistingJobSetupInput(id: $0.id, name: trimmedName, color: selectedColorHex)
    }
    return (trimmedName, existingJobSetup)
  }

  private func submit() async {
    guard !isSaving else { return }
    validationError = nil
    guard onboardingData.hasValidWageSelection else {
      validationError = String(localized: .tariffUnavailable)
      return
    }
    guard let setup = validatedSetup() else { return }

    isSaving = true
    let didSave = await onSave(
      AddJobSetupInput(
        existingJobSetup: setup.existingJobSetup,
        name: setup.name,
        color: selectedColorHex,
        currency: resolvedCurrency,
        payrollDay: payrollDay,
        baselineSnapshot: onboardingData.baselineSnapshotInput
      )
    )
    isSaving = false

    if didSave {
      dismiss()
    } else if !Task.isCancelled {
      showSaveError = true
    }
  }

  private var resolvedCurrency: String {
    if !onboardingData.currency.isEmpty {
      return onboardingData.currency
    }
    if !initialCurrency.isEmpty {
      return initialCurrency
    }
    return "kr"
  }
}
