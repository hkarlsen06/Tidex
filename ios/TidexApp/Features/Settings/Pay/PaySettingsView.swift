import SwiftUI

// MARK: - Pay Settings View

struct PaySettingsView: View {
  @Environment(\.dismiss) private var dismiss
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var viewModel: PaySettingsViewModel
  @State private var showingEditJobSheet = false
  @State private var paySetupJob: Job?
  @State private var showingArchiveConfirmation = false
  @ScaledMetric(relativeTo: .body) private var actionIconWidth: CGFloat = 22

  init(initialJobId: String? = nil, initialDate: Date = Date()) {
    _viewModel = State(
      wrappedValue: PaySettingsViewModel(
        initialSelectedJobId: initialJobId, initialDate: initialDate
      ))
  }

  private var showsPlaceholder: Bool { viewModel.isLoading && viewModel.snapshots.isEmpty }

  var body: some View {
    ZStack {
      Color.tidexBackground
        .ignoresSafeArea()

      if showsPlaceholder {
        loadingView
      } else {
        mainContent
      }
    }
    .motionAnimation(.feedback, value: showsPlaceholder, reduceMotion: reduceMotion)
    .navigationTitle(String(localized: .settingsPayTitle))
    .navigationBarTitleDisplayMode(.inline)
    .sheet(item: $viewModel.presentedSheet) { sheet in
      sheetContent(sheet)
    }
    .sheet(item: $paySetupJob) { job in
      JobPaySetupSheet(
        job: job,
        initialCurrency: viewModel.userCurrency
      ) { input in
        await viewModel.completePaySetup(for: job, input: input)
      }
    }
    .sheet(isPresented: $showingEditJobSheet) {
      if let job = viewModel.selectedJob {
        EditWorkplaceSheet(
          initialName: job.name,
          initialColorHex: job.color,
          currency: JobCurrencySetting(
            value: viewModel.userCurrency, canChange: viewModel.canChangeCurrency
          ) { await viewModel.updateCurrency($0) }
        ) { name, color in
          await viewModel.updateSelectedJobMetadata(name: name, color: color)
        }
      }
    }
    .sheet(
      isPresented: Binding(
        get: { viewModel.shouldRequireJobReselectionSheet },
        set: { _ in }
      )
    ) {
      RequiredJobReselectionSheet(
        jobs: viewModel.activeJobs,
        onSelect: { viewModel.resolveRequiredJobSelection($0) }
      )
      .interactiveDismissDisabled(true)
    }
    .confirmationDialog(
      String(localized: .settingsPayJobActionsArchiveConfirmTitle),
      isPresented: $showingArchiveConfirmation,
      titleVisibility: .visible
    ) {
      Button(String(localized: .settingsPayJobActionsArchive)) {
        Task {
          if await viewModel.archiveSelectedJob() {
            dismiss()
          }
        }
      }

      Button(role: .cancel) {
      } label: {
        Text(.commonCancel)
      }
    } message: {
      Text(.settingsPayJobActionsArchiveConfirmMessage)
    }
    .alert(
      viewModel.errorTitle ?? String(localized: .commonError),
      isPresented: .init(
        get: { viewModel.errorMessage != nil && viewModel.presentedSheet == nil },
        set: { if !$0 { viewModel.clearError() } }
      )
    ) {
      Button(String(localized: .commonOk)) {
        viewModel.clearError()
      }
    } message: {
      if let error = viewModel.errorMessage {
        Text(error)
      }
    }
    .task {
      await viewModel.loadData()
    }
  }

}

extension PaySettingsView {
  @ViewBuilder
  private func sheetContent(_ sheet: PaySettingsPresentation) -> some View {
    switch sheet {
    case .whatChanged:
      PayChangeChecklistSheet(
        items: viewModel.changeItems,
        onContinue: { viewModel.startChange($0) },
        onCancel: { viewModel.closeSheet() })
    case .setup(let item):
      setupSheet(item)
    case .editor(let route):
      WageSnapshotEditorSheet(
        route: route,
        snapshots: viewModel.snapshots,
        schedule: viewModel.selectedJobPayoutSchedule,
        userCurrency: viewModel.userCurrency,
        saveError: viewModel.errorMessage,
        halfTaxMonth: HalfTaxMonthSetting(month: viewModel.selectedJobHalfTaxMonth) { month in
          await viewModel.updateHalfTaxMonth(month)
        },
        shiftCount: { viewModel.shiftCount(for: $0) },
        onSave: { await viewModel.saveChange($0) },
        onCancel: { viewModel.closeSheet() }
      )
    case .entry(let snapshot):
      entryDetail(snapshot)
    case .correctPayday(let change):
      correctionSheet(change)
    case .paydayChange(let change):
      PaydayChangeDetailSheet(
        change: change,
        schedule: viewModel.selectedJobPayoutSchedule,
        through: viewModel.selectedJobPaydayTimeline.lastDay(
          of: change, periods: viewModel.selectedJobPayoutSchedule.periods),
        onEdit: { viewModel.correctPaydayChange(change) },
        onRemove: { await viewModel.removePaydayChange(change) },
        onClose: { viewModel.closeSheet() }
      )
    }
  }

  private func setupSheet(_ item: PayChangeItem) -> some View {
    PaySetupSheet(
      item: item, date: viewModel.reviewDate, snapshots: viewModel.snapshots,
      schedule: viewModel.selectedJobPayoutSchedule, currency: viewModel.userCurrency,
      halfTaxMonth: viewModel.selectedJobHalfTaxMonth,
      onChange: { viewModel.startChange(of: item) },
      onClose: { viewModel.closeSheet() })
  }

  private func correctionSheet(_ change: PaydayTimeline.Change) -> some View {
    PaydayCorrectionSheet(
      timeline: viewModel.selectedJobPaydayTimeline,
      periods: viewModel.selectedJobPayoutSchedule.periods,
      correcting: change,
      saveError: viewModel.errorMessage,
      onSave: { await viewModel.savePayday($0) },
      onCancel: { viewModel.closeSheet() }
    )
  }

  @ViewBuilder
  private func entryDetail(_ snapshot: WageSnapshot) -> some View {
    if let entry = viewModel.timelineEntry(for: snapshot) {
      WageEntryDetailSheet(
        entry: entry,
        currency: viewModel.userCurrency,
        shiftCount: viewModel.shiftCount(for: snapshot),
        onCorrect: { viewModel.correctEntry(snapshot) },
        onDelete: { viewModel.requestDelete(snapshot: snapshot) },
        onClose: { viewModel.closeSheet() }
      )
      .confirmationDialog(
        String(localized: .settingsPayDeleteConfirmTitle),
        isPresented: $viewModel.showingDeleteConfirmation,
        titleVisibility: .visible
      ) {
        Button(role: .destructive) {
          Task { await viewModel.confirmDelete() }
        } label: {
          Text(.commonDelete)
        }

        Button(role: .cancel) {
          viewModel.cancelDelete()
        } label: {
          Text(.commonCancel)
        }
      } message: {
        Text(deleteConfirmationMessage)
      }
    }
  }

  private var loadingView: some View {
    ScrollView {
      PaySettingsSection(title: .settingsPayCurrentTitle) {
        ForEach(0..<8, id: \.self) { index in
          if index > 0 { PaySettingsRowDivider() }
          HStack(spacing: Spacing.lg) {
            Capsule().frame(maxWidth: index.isMultiple(of: 2) ? 112 : 84)
            Spacer(minLength: 0)
            Capsule().frame(maxWidth: index.isMultiple(of: 2) ? 64 : 100)
          }
          .frame(height: Spacing.sm)
          .foregroundStyle(Color.tidexTextMuted.opacity(0.18))
          .padding(.horizontal, Spacing.md)
          .frame(minHeight: 52)
        }
      }
      .redacted(reason: .placeholder)
      .shimmer()
      .tidexContainerMargins()
      .padding(.vertical, Spacing.lg)
      .adaptiveContentWidth()
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text(.commonLoading))
    .allowsHitTesting(false)
  }

  // MARK: - Main Content

  @ViewBuilder
  private var mainContent: some View {
    ScrollView {
      VStack(spacing: Spacing.lg) {
        if viewModel.shouldShowWorkplaceHeader {
          PaySettingsJobHeader(
            name: viewModel.selectedJobName,
            colorHex: viewModel.selectedJob?.color,
            isDefault: viewModel.isSelectedJobDefault,
            isConfigured: viewModel.isSelectedJobConfigured
          )
        }

        if viewModel.isSelectedJobConfigured {
          currentPayCard
          payHistory
        } else {
          finishPaySetupPanel
        }

        jobActionsPanel

        // Bottom padding
        Spacer()
          .frame(height: Spacing.xxl)
      }
      .tidexContainerMargins()
      .padding(.vertical, Spacing.lg)
      .adaptiveContentWidth()
    }
  }

  private var currentPayCard: some View {
    CurrentPayCard(
      date: $viewModel.reviewDate,
      snapshots: viewModel.snapshots,
      currency: viewModel.userCurrency,
      schedule: viewModel.selectedJobPayoutSchedule,
      halfTaxMonth: viewModel.selectedJobHalfTaxMonth,
      onOpen: { viewModel.openSetup($0) }
    )
  }

  @ViewBuilder
  private var payHistory: some View {
    AddPayChangeButton { viewModel.openNewChange() }
    WageHistoryTimelineView(
      items: viewModel.historyItems,
      currency: viewModel.userCurrency,
      onSelect: { viewModel.openEntry($0) },
      onSelectPayday: { viewModel.openPaydayEntry($0) }
    )
  }

  private var finishPaySetupPanel: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      Image(systemName: "exclamationmark.circle.fill")
        .font(.tidexTitle)
        .foregroundStyle(Color.tidexWarning)
        .accessibilityHidden(true)

      Text(.settingsPaySetupFinishTitle)
        .font(.tidexTitle)
        .foregroundStyle(Color.tidexTextPrimary)

      Text(.settingsPaySetupFinishDescription)
        .font(.tidexSubheadline)
        .foregroundStyle(Color.tidexTextSecondary)

      Button {
        paySetupJob = viewModel.selectedJob
      } label: {
        Text(.settingsPaySetupFinishButton)
          .font(.tidexButton)
          .foregroundStyle(Color.tidexTextOnBrand)
          .tidexActionLabel()
          .background(Color.tidexBlue, in: Capsule())
      }
      .buttonStyle(TidexPressStyle())
      .disabled(viewModel.selectedJob == nil)
      .opacity(viewModel.selectedJob == nil ? 0.5 : 1)
    }
    .padding(Spacing.md)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Color.tidexSurfacePrimary)
    .clipShape(RoundedRectangle(cornerRadius: CornerRadius.lg, style: .continuous))
  }

  @ViewBuilder
  private var jobActionsPanel: some View {
    if viewModel.selectedJob != nil {
      PaySettingsSection(
        title: .settingsPayJobActionsTitle,
        footer: viewModel.selectedJobManagementHint.map { Text($0) }
      ) {
        editJobButton

        jobActionDivider

        if !viewModel.isSelectedJobDefault {
          setDefaultButton

          jobActionDivider
        }

        archiveJobButton
      }
    }
  }

  private var editJobButton: some View {
    Button {
      showingEditJobSheet = true
    } label: {
      jobActionRow(
        icon: "pencil",
        title: String(localized: .settingsPayEditJobTitle),
        tint: .tidexBlueText
      )
    }
    .buttonStyle(TidexPressStyle())
  }

  private var setDefaultButton: some View {
    Button {
      Task {
        await viewModel.setSelectedJobAsDefault()
      }
    } label: {
      jobActionRow(
        icon: "checkmark.circle",
        title: String(localized: .settingsPayJobActionsSetDefault),
        tint: .tidexBlueText,
        isEnabled: viewModel.canSetSelectedJobAsDefault
          && !viewModel.isProcessingJobAction
      )
    }
    .buttonStyle(TidexPressStyle())
    .disabled(!viewModel.canSetSelectedJobAsDefault || viewModel.isProcessingJobAction)
  }

  private var archiveJobButton: some View {
    Button {
      showingArchiveConfirmation = true
    } label: {
      jobActionRow(
        icon: "archivebox",
        title: String(localized: .settingsPayJobActionsArchive),
        tint: .tidexBlueText,
        isEnabled: viewModel.canArchiveSelectedJob && !viewModel.isProcessingJobAction
      )
    }
    .buttonStyle(TidexPressStyle())
    .disabled(!viewModel.canArchiveSelectedJob || viewModel.isProcessingJobAction)
  }

  /// Starts under the row titles, past the icon column.
  private var jobActionDivider: some View {
    Divider()
      .padding(.leading, Spacing.md + actionIconWidth + Spacing.sm)
  }

  private func jobActionRow(
    icon: String,
    title: String,
    tint: Color,
    isEnabled: Bool = true
  ) -> some View {
    HStack(spacing: Spacing.sm) {
      Image(systemName: icon)
        .font(.tidexBodyMedium)
        .foregroundStyle(tint)
        .frame(width: actionIconWidth)
        .accessibilityHidden(true)

      Text(title)
        .font(.tidexBodyMedium)
        .foregroundStyle(tint)

      Spacer()
    }
    .padding(.horizontal, Spacing.md)
    .frame(minHeight: 52)
    .frame(maxWidth: .infinity, alignment: .leading)
    .contentShape(Rectangle())
    .opacity(isEnabled ? 1 : 0.45)
  }

  // MARK: - Delete Confirmation Message

  private var deleteConfirmationMessage: String {
    let count = viewModel.affectedShiftCount
    let confirmation =
      count == 0
      ? String(localized: .settingsPayDeleteConfirmation)
      : String(localized: .settingsPayDeleteConfirmationWithShifts(Int(count)))
    return confirmation + "\n\n" + String(localized: .settingsPayDeleteImpact)
  }
}

// MARK: - Preview

#Preview {
  NavigationStack {
    PaySettingsView()
  }
}
