import SwiftUI

// MARK: - Pay Settings View

struct PaySettingsView: View {
  @Environment(\.dismiss) private var dismiss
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

  var body: some View {
    ZStack {
      Color.tidexBackground
        .ignoresSafeArea()

      if viewModel.isLoading, viewModel.snapshots.isEmpty {
        // Initial loading state
        loadingView
      } else {
        // Main content
        mainContent
      }
    }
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
          initialColorHex: job.color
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
    case .whatChanged(let item):
      PayChangeChecklistSheet(
        items: viewModel.changeItems, checked: item,
        onContinue: { viewModel.startChange($0) },
        onPayday: viewModel.canChangePayday ? { viewModel.openPaydayChange() } : nil,
        onCancel: { viewModel.closeSheet() })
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
        onSave: { target, settings in
          await viewModel.saveChange(target: target, settings: settings)
        },
        onCancel: { viewModel.closeSheet() }
      )
    case .entry(let snapshot):
      entryDetail(snapshot)
    case .changePayday:
      paydaySheet(editing: nil)
    case .editPayday(let change):
      paydaySheet(editing: change)
    case .paydayChange(let change):
      PaydayChangeDetailSheet(
        change: change,
        schedule: viewModel.selectedJobPayoutSchedule,
        through: viewModel.selectedJobPaydayTimeline.lastDay(
          of: change, periods: viewModel.selectedJobPayoutSchedule.periods),
        onEdit: { viewModel.editPaydayChange(change) },
        onRemove: { await viewModel.removePaydayChange(change) },
        onClose: { viewModel.closeSheet() }
      )
    }
  }

  private func paydaySheet(editing change: PaydayTimeline.Change?) -> some View {
    PaydayChangeSheet(
      timeline: viewModel.selectedJobPaydayTimeline,
      periods: viewModel.selectedJobPayoutSchedule.periods,
      editing: change,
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

  // MARK: - Loading View

  @ViewBuilder
  private var loadingView: some View {
    VStack(spacing: Spacing.md) {
      ProgressView()
        .progressViewStyle(CircularProgressViewStyle(tint: .tidexBrandPrimary))

      Text(.commonLoading)
        .font(.tidexSubheadline)
        .foregroundStyle(Color.tidexTextSecondary)
    }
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
          jobPayCard
        } else {
          finishPaySetupPanel
        }

        jobActionsPanel

        // Bottom padding
        Spacer()
          .frame(height: Spacing.xxl)
      }
      .padding(.horizontal, Spacing.md)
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
      onEdit: { viewModel.openCurrentPayRow($0) },
      onEditPayday: { viewModel.openPaydayChange() }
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

  private var jobPayCard: some View {
    GlobalPaySettingsCard(
      title: .settingsPayJobTitle,
      jobId: viewModel.selectedJobId,
      currency: viewModel.userCurrency,
      payrollDay: viewModel.selectedJobPayrollDay,
      halfTaxMonth: viewModel.selectedJobHalfTaxMonth,
      canChangeCurrency: viewModel.canChangeCurrency,
      onUpdateCurrency: { value in
        await viewModel.updateCurrency(value)
      },
      payPeriod: PayPeriodSetting(schedule: viewModel.selectedJobPayoutSchedule) { value in
        await viewModel.updatePayPeriod(value)
      }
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
          .font(.tidexLabelStrong)
          .foregroundStyle(Color.tidexTextOnBrand)
          .frame(maxWidth: .infinity)
          .padding(.vertical, Spacing.sm)
          .background(Color.tidexBlue)
          .clipShape(Capsule())
      }
      .buttonStyle(.plain)
      .disabled(viewModel.selectedJob == nil)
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
    .buttonStyle(.plain)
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
    .buttonStyle(.plain)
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
    .buttonStyle(.plain)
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
