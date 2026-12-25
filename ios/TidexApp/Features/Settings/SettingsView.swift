import SwiftUI
import os.log

private let logger = Logger(subsystem: "no.tidex.app", category: "SettingsView")

/// Settings main menu view
/// Shown as the profile tab, and as a sheet when another screen opens a settings page directly.
struct SettingsView: View {
  @Environment(AppCoordinator.self) private var coordinator
  @Environment(\.dismiss) private var dismiss
  @Environment(\.layoutDirection) private var layoutDirection
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  private let initialDestination: SettingsDestination?
  private let sheetPresentationDetent: Binding<PresentationDetent>?
  private let directPayManagerCompactDetent: PresentationDetent
  /// Set when shown as the profile tab. Deep links write a request here to open a page.
  private let tabRequest: Binding<TabRequest?>?

  /// Email shown under the name in the profile card
  @State private var profileEmail: String?

  /// Whether the current user can access admin settings
  /// Requires the admin role.
  @State private var canAccessAdminSettings = false
  /// Whether to show the pay job chooser before opening pay settings.
  @State private var showPayJobChooser = false
  /// Whether to show the calendar-link shift import sheet.
  @State private var showCalendarImport = false
  /// Whether to show quick add-job sheet from the pay chooser.
  @State private var showPayAddJobSheet = false
  /// Current presentation size for the pay job chooser sheet.
  @State private var payChooserPresentationDetent: PresentationDetent = .medium
  /// Job detail currently presented from the pay job chooser.
  @State private var payChooserDetailRoute: PayChooserDetailRoute?
  /// Active jobs used in pay chooser.
  @State private var payChooserJobs: [Job] = []
  /// Archived jobs for optional display in the job picker.
  @State private var payArchivedJobs: [Job] = []
  /// Jobs that already have the required baseline wage snapshot.
  @State private var payConfiguredJobIds: Set<String> = []
  /// Currency used to initialize job wage setup flow.
  @State private var payChooserCurrency: String = "kr"
  /// Payroll day inherited by newly created basic jobs.
  @State private var payChooserPayrollDay = 15
  /// User ID for the current pay chooser session.
  @State private var payChooserUserId: String?
  /// Selected job in the pay chooser (confirmed explicitly before navigation).
  @State private var selectedPayChooserJobId: String?
  /// Toggles archived jobs visibility in the management sheet.
  @State private var showArchivedPayJobs = false
  /// Error shown when preparing pay chooser/add fails.
  @State private var payChooserError: String?
  /// Alert shown for pay chooser errors that require immediate attention.
  @State private var payChooserErrorAlert: PayChooserErrorAlert?
  /// Job currently processing a row action.
  @State private var payJobManagementLoadingJobId: String?
  /// Job awaiting destructive delete confirmation from the pay chooser.
  @State private var pendingPayChooserDeleteJob: JobDeletionPreview?
  /// Job currently being configured with a baseline wage snapshot.
  @State private var paySetupJob: Job?
  /// Follow-up action after a pay setup sheet succeeds.
  @State private var pendingPaySetupAction: PaySetupAction?
  /// What to present once the pay chooser sheet finishes dismissing.
  @State private var pendingChooserDismissAction: PendingChooserDismissAction?
  /// What to present once the pay setup sheet finishes dismissing.
  @State private var pendingPaySetupDismissAction: PendingPaySetupDismissAction?
  /// Guards against duplicate pay-entry taps while loading job state.
  @State private var isOpeningPaySettings = false
  /// Navigation path for settings subviews
  @State private var navigationPath = NavigationPath()
  @State private var didApplyInitialDestination = false
  @State private var pendingPayChooser = false
  @State private var isVisible = false
  @AppStorage(ConnectAIPromoCard.dismissedKey) private var hasDismissedConnectAICard = false

  private let jobsRepository = JobsRepository.shared
  private let settingsRepository = SettingsRepository.shared
  private let jobPaySetupStatusService = JobPaySetupStatusService.shared
  private let profileAvatarSize: CGFloat = 64

  private enum PaySetupAction: Equatable {
    case openPay
    case setDefault
  }

  /// What to present once the pay chooser sheet has finished dismissing.
  private enum PendingChooserDismissAction {
    case presentJobSetup(Job)
    case presentAddJobSheet
  }

  /// What to present once the pay setup sheet has finished dismissing.
  private enum PendingPaySetupDismissAction {
    case presentChooser
    case presentPayScreen(jobId: String)
  }

  private struct PayChooserDetailRoute: Identifiable, Hashable {
    let jobId: String

    var id: String { jobId }
  }

  private struct PayChooserErrorAlert: Identifiable {
    let id = UUID()
    let title: String
    let message: String
  }

  /// Asks the profile tab to return to its root and optionally open a page.
  struct TabRequest: Equatable {
    let id = UUID()
    let destination: SettingsDestination?
  }

  /// Settings navigation destinations
  enum SettingsDestination: Hashable {
    case profile
    case security
    case notifications
    case appearance
    case siriAndWidgets
    case connectAI
    case pay(jobId: String?)
    case recurringShifts
    case calendarSync(calendarSetupIntent: CalendarSubscriptionSetupIntent? = nil)
    case data
    case syncConflicts
    case feedback
    case admin
    #if DEBUG
      case debug
    #endif
  }

  private var profileName: String {
    let name = coordinator.userDisplayName.trimmingCharacters(in: .whitespacesAndNewlines)
    return name == "User" && profileEmail?.isEmpty != false ? "" : name
  }

  private var userInitials: String {
    profileName.split(whereSeparator: \.isWhitespace)
      .prefix(2)
      .compactMap(\.first)
      .map { String($0).uppercased() }
      .joined()
  }

  init(
    initialDestination: SettingsDestination? = nil,
    sheetPresentationDetent: Binding<PresentationDetent>? = nil,
    directPayManagerCompactDetent: PresentationDetent = .medium
  ) {
    self.initialDestination = initialDestination
    self.sheetPresentationDetent = sheetPresentationDetent
    self.directPayManagerCompactDetent = directPayManagerCompactDetent
    self.tabRequest = nil
  }

  /// Creates the profile tab root.
  init(tabRequest: Binding<TabRequest?>) {
    self.initialDestination = nil
    self.sheetPresentationDetent = nil
    self.directPayManagerCompactDetent = .medium
    self.tabRequest = tabRequest
  }

  private var isTabRoot: Bool {
    tabRequest != nil
  }

  var body: some View {
    Group {
      if presentsPayChooserDirectly {
        payJobChooserDirectView
      } else {
        settingsRootView
      }
    }
    .task {
      await loadAccountDetails()
    }
    .sheet(isPresented: $showPayJobChooser, onDismiss: handleChooserDismiss) {
      payJobChooserSheet
    }
    .sheet(isPresented: $showCalendarImport) {
      CalendarImportView()
    }
    .sheet(isPresented: $showPayAddJobSheet, onDismiss: handlePaySetupDismiss) {
      AddJobSheet(
        initialCurrency: payChooserCurrency,
        initialPayrollDay: payChooserPayrollDay,
        setupDismissTitle: String(localized: .settingsPaySetupLaterButton),
        onSaveBasics: { input in
          await createBasicPayJobForSetup(input: input)
        }
      ) { input in
        await completeConfiguredPayJob(input: input)
      }
    }
    .sheet(item: $paySetupJob, onDismiss: handlePaySetupDismiss) { job in
      JobPaySetupSheet(
        job: job,
        initialCurrency: job.currency,
        dismissTitle: String(localized: .settingsPaySetupLaterButton)
      ) { input in
        await completePaySetup(for: job, input: input)
      }
    }
    .task(id: pendingPayChooser && isVisible) {
      guard pendingPayChooser, isVisible else { return }
      await openPaySettings()
      pendingPayChooser = false
    }
    .onDisappear { isVisible = false }
    .onAppear {
      isVisible = true
      applyInitialDestinationIfNeeded()
      applyTabRequestIfNeeded()
    }
    .onChange(of: tabRequest?.wrappedValue) { _, _ in
      applyTabRequestIfNeeded()
    }
    .onReceive(NotificationCenter.default.publisher(for: .tabReselected)) { notification in
      guard isTabRoot, notification.userInfo?["tab"] as? MainTabView.Tab == .profile else {
        return
      }
      navigationPath = NavigationPath()
    }
  }

}

extension SettingsView {
  private var presentsPayChooserDirectly: Bool {
    guard case .pay(let jobId)? = initialDestination else { return false }
    return jobId == nil
  }

  private var settingsRootView: some View {
    NavigationStack(path: $navigationPath) {
      settingsList
        .listStyle(.insetGrouped)
        .adaptiveContentWidth()
        .tidexListBackground()
        .navigationTitle(isTabRoot ? "" : String(localized: .settingsTitle))
        .navigationBarTitleDisplayMode(isTabRoot ? .inline : .large)
        .toolbar {
          if isTabRoot {
            TabTitleToolbarItem(title: .settingsTitle)
          } else {
            ToolbarItem(placement: .confirmationAction) {
              Button(String(localized: .commonDone)) {
                dismiss()
              }
            }
          }
        }
        .navigationDestination(for: AddShiftRoute.self) { _ in
          AddShiftScreen()
        }
        .addShiftRoute(on: isTabRoot ? .profile : nil, path: $navigationPath)
        .navigationDestination(for: SettingsDestination.self) { destination in
          settingsDestinationView(destination)
            .adaptiveContentWidth()
            .tidexListBackground()
            .toolbarRole(.editor)
        }
    }
  }

  private var settingsList: some View {
    List {
      Group {
        Section {
          profileCard
        }

        connectAISection
        accountSection
        preferencesSection
        workSection
        supportSection
        adminSection
        debugSection
        SettingsBuildSection()
      }
      .listRowBackground(Color.tidexSurfacePrimary)
    }
  }

  @ViewBuilder
  private func settingsDestinationView(_ destination: SettingsDestination) -> some View {
    switch destination {
    case .profile:
      ProfileSettingsView {
        navigationPath.append(SettingsDestination.security)
      }

    case .security:
      SecuritySettingsView()

    case .notifications:
      NotificationSettingsView()

    case .appearance:
      AppearanceSettingsView()

    case .siriAndWidgets:
      SiriAndWidgetsSettingsView()

    case .connectAI:
      ConnectAISettingsView()

    case .pay(let jobId):
      PaySettingsView(initialJobId: jobId)

    case .recurringShifts:
      RecurringShiftsSettingsView()

    case .calendarSync(let calendarSetupIntent):
      CalendarSyncSettingsView(calendarSetupIntent: calendarSetupIntent)

    case .data:
      DataSettingsView()

    case .syncConflicts:
      SyncConflictsView()

    case .feedback:
      FeedbackSettingsView()

    case .admin:
      AdminSettingsView()

    #if DEBUG
      case .debug:
        SyncDebugView()
    #endif
    }
  }

  private var payJobChooserDirectView: some View {
    payJobChooserNavigationStack(isPresentedAsNestedSheet: false)
      .task {
        await openPaySettings(presentAsSheet: false)
      }
  }

  private var profileCard: some View {
    let layout =
      dynamicTypeSize.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: Spacing.sm))
      : AnyLayout(HStackLayout(spacing: Spacing.md))
    return NavigationLink(value: SettingsDestination.profile) {
      layout {
        profileAvatar

        VStack(alignment: .leading, spacing: Spacing.xxs) {
          Text(profileName.isEmpty ? String(localized: .tabsProfile) : profileName)
            .font(.tidexTitle)
            .foregroundStyle(Color.tidexTextPrimary)
            .lineLimit(dynamicTypeSize.isAccessibilitySize ? nil : 2)
            .fixedSize(horizontal: false, vertical: true)

          if let profileEmail, !profileEmail.isEmpty {
            Text(profileEmail)
              .font(.tidexSubheadline)
              .foregroundStyle(Color.tidexTextSecondary)
              .fixedSize(horizontal: false, vertical: true)
          }
        }
        .layoutPriority(1)
      }
      .padding(.vertical, Spacing.xs)
    }
    .accessibilityIdentifier("settings.profile-card")
  }

  private var profileAvatar: some View {
    let initials = userInitials
    return AvatarView(
      url: coordinator.userAvatarUrl, initials: initials, size: profileAvatarSize
    )
    .overlay {
      if initials.isEmpty, coordinator.userAvatarUrl?.isEmpty != false {
        Image(systemName: "person.fill")
          .resizable()
          .scaledToFit()
          .padding(Spacing.md)
          .foregroundStyle(Color.tidexBlueText)
          .accessibilityHidden(true)
      }
    }
  }

  private var accountSection: some View {
    Section(String(localized: .settingsMenuAccountLabel)) {
      NavigationLink(value: SettingsDestination.security) {
        Label(String(localized: .settingsMenuSecurityLabel), systemImage: "lock.shield")
      }
    }
  }

  private var preferencesSection: some View {
    Section(String(localized: .settingsGroupPreferences)) {
      NavigationLink(value: SettingsDestination.notifications) {
        Label(String(localized: .settingsMenuNotificationsLabel), systemImage: "bell")
      }

      NavigationLink(value: SettingsDestination.appearance) {
        Label(String(localized: .settingsMenuAppearanceLabel), systemImage: "paintpalette")
      }
    }
  }

  private var workSection: some View {
    Section(String(localized: .settingsGroupWork)) {
      Button {
        Task { await openPaySettings() }
      } label: {
        HStack {
          Label(String(localized: .settingsMenuPayLabel), systemImage: "banknote")
          Spacer()
          ProfileDisclosureChevron()
            .frame(minWidth: 20, minHeight: 20)
            .tidexBusyLabel(isOpeningPaySettings, tint: .tidexBlueText)
        }
      }
      // A Button row draws its label in the tint color, so match the NavigationLink rows.
      .tint(.tidexTextPrimary)
      .disabled(isOpeningPaySettings)
      .accessibilityValue(isOpeningPaySettings ? Text(.commonLoading) : Text(verbatim: ""))

      NavigationLink(value: SettingsDestination.recurringShifts) {
        Label(String(localized: .settingsMenuRecurringShiftsLabel), systemImage: "repeat.circle")
      }

      NavigationLink(value: SettingsDestination.calendarSync()) {
        Label(String(localized: .calendarSubscriptionTitle), systemImage: "calendar.badge.clock")
      }

      Button {
        showCalendarImport = true
      } label: {
        HStack {
          Label(String(localized: .calendarImportTitle), systemImage: "calendar.badge.plus")
          Spacer()
          ProfileDisclosureChevron()
        }
      }
      .tint(.tidexTextPrimary)
    }
  }

  @ViewBuilder
  private var connectAISection: some View {
    let links = AIAssistant.connectLinks(listings: AppGate.shared.aiListings)
    if !hasDismissedConnectAICard, !links.isEmpty {
      Section {
        ConnectAIPromoCard(links: links) {
          MotionTokens.animate(.subtle, reduceMotion: reduceMotion) {
            hasDismissedConnectAICard = true
          }
        }
      }
    }
  }

  private var supportSection: some View {
    Section(String(localized: .settingsGroupSupportData)) {
      NavigationLink(value: SettingsDestination.siriAndWidgets) {
        Label(String(localized: .settingsMenuSiriWidgetsLabel), systemImage: "apps.iphone")
      }
      .accessibilityIdentifier("settings.siri-widgets")

      NavigationLink(value: SettingsDestination.connectAI) {
        Label(String(localized: .settingsConnectAILabel), systemImage: "sparkles")
      }
      .accessibilityIdentifier("settings.connect-ai")

      NavigationLink(value: SettingsDestination.feedback) {
        Label(String(localized: .settingsMenuFeedbackLabel), systemImage: "message")
      }

      NavigationLink(value: SettingsDestination.data) {
        Label(String(localized: .settingsMenuDataLabel), systemImage: "doc.text")
      }

      if SyncCoordinator.shared.conflictCount > 0 {
        NavigationLink(value: SettingsDestination.syncConflicts) {
          LabeledContent {
            Text(SyncCoordinator.shared.conflictCount, format: .number)
              .monospacedDigit()
          } label: {
            Label(
              String(localized: .syncConflictsTitle),
              systemImage: "exclamationmark.arrow.triangle.2.circlepath")
          }
        }
      }
    }
  }

  @ViewBuilder
  private var adminSection: some View {
    if canAccessAdminSettings {
      Section(String(localized: .settingsGroupAdmin)) {
        NavigationLink(value: SettingsDestination.admin) {
          Label(
            String(localized: .settingsMenuAdminLabel),
            systemImage: "shield.lefthalf.filled.badge.checkmark"
          )
        }
      }
    }
  }

  @ViewBuilder
  private var debugSection: some View {
    #if DEBUG
      Section {
        NavigationLink(value: SettingsDestination.debug) {
          Label("Debug", systemImage: "ladybug")
        }
      }
    #endif
  }

  // MARK: - Actions

  private func applyInitialDestinationIfNeeded() {
    guard !didApplyInitialDestination, let initialDestination else { return }
    didApplyInitialDestination = true
    open(initialDestination)
  }

  /// Consumes a deep link request from the tab bar: back to the root, then the requested page.
  private func applyTabRequestIfNeeded() {
    guard let tabRequest, let request = tabRequest.wrappedValue else { return }
    tabRequest.wrappedValue = nil
    navigationPath = NavigationPath()
    if let destination = request.destination {
      open(destination)
    }
  }

  private func open(_ destination: SettingsDestination) {
    switch destination {
    case .pay(let jobId):
      if let jobId {
        navigationPath.append(SettingsDestination.pay(jobId: jobId))
      } else if !presentsPayChooserDirectly {
        pendingPayChooser = true
      }

    default:
      navigationPath.append(destination)
    }
  }

  /// Loads the email for the profile card and checks admin access from the same session.
  private func loadAccountDetails() async {
    do {
      let session = try await AuthSessionManager.shared.getSession()
      profileEmail = session.user.email
      canAccessAdminSettings = session.user.isAdmin
    } catch {
      // Silently fail closed - hide admin menu item by default.
      canAccessAdminSettings = false
      logger.debug("Could not check admin access status: \(error.localizedDescription)")
    }
  }

  private func openPaySettings(presentAsSheet: Bool = true) async {
    guard !isOpeningPaySettings else { return }
    isOpeningPaySettings = true
    defer { isOpeningPaySettings = false }

    do {
      let userId = try await AuthSessionManager.shared.localDataUserId()
      payChooserUserId = userId
      refreshPayJobLists(for: userId)
      refreshPayChooserDefaults(for: userId)
      clearPayChooserError()
      showArchivedPayJobs = false
      payChooserDetailRoute = nil
      applyPayChooserDetent(archivedVisible: false)
      if presentAsSheet {
        showPayJobChooser = true
      }
    } catch {
      logger.error("Failed to prepare pay settings: \(error.localizedDescription)")
      presentPayChooserError(error)
      if presentAsSheet {
        showPayJobChooser = true
      }
    }
  }

  private func applyPayChooserDetent(
    archivedVisible: Bool? = nil
  ) {
    let isArchivedVisible = archivedVisible ?? showArchivedPayJobs
    let targetDetent: PresentationDetent = isArchivedVisible ? .large : compactPayChooserDetent

    if presentsPayChooserDirectly {
      sheetPresentationDetent?.wrappedValue = targetDetent
    } else {
      payChooserPresentationDetent = targetDetent
    }
  }

  private var compactPayChooserDetent: PresentationDetent {
    presentsPayChooserDirectly ? directPayManagerCompactDetent : .medium
  }

  private func createBasicPayJobForSetup(input: AddJobBasicsInput) async -> Job? {
    do {
      let userId: String
      if let payChooserUserId {
        userId = payChooserUserId
      } else {
        userId = try await AuthSessionManager.shared.localDataUserId()
        payChooserUserId = userId
      }

      let createdJob = try await jobsRepository.createJob(
        userId: userId,
        name: input.name,
        color: input.color,
        currency: input.currency,
        payrollDay: input.payrollDay,
        halfTaxMonth: input.halfTaxMonth,
        monthlyGoal: nil
      )

      selectedPayChooserJobId = createdJob.id
      refreshPayJobLists(for: userId)
      refreshPayChooserDefaults(for: userId)
      return createdJob
    } catch {
      logger.error("Failed to create basic job from chooser: \(error.localizedDescription)")
      presentPayChooserError(error)
      return nil
    }
  }

  /// The cached chooser user id, or the signed-in user's id when none is cached yet.
  private func resolvePayChooserUserId() async -> String? {
    if let payChooserUserId {
      return payChooserUserId
    }
    return try? await AuthSessionManager.shared.localDataUserId()
  }

  private func completeConfiguredPayJob(input: AddJobSetupInput) async -> Bool {
    guard let userId = await resolvePayChooserUserId() else {
      presentPayChooserError(String(localized: .settingsPayChooseJobErrorNotAuthenticated))
      return false
    }

    guard let existingJobSetup = input.existingJobSetup else {
      presentPayChooserError(String(localized: .settingsPayErrorSaveFailed))
      return false
    }

    do {
      guard
        try await jobsRepository.updateJob(
          userId: userId,
          jobId: existingJobSetup.id,
          name: input.name,
          color: input.color
        ) != nil
      else {
        throw JobsRepositoryError.jobNotFound
      }

      let configuredJob = try await jobsRepository.completePaySetup(
        userId: userId,
        jobId: existingJobSetup.id,
        payrollDay: input.payrollDay,
        halfTaxMonth: input.halfTaxMonth,
        monthlyGoal: jobsRepository.getJob(id: existingJobSetup.id)?.monthly_goal,
        baselineSnapshot: input.baselineSnapshot
      )

      selectedPayChooserJobId = configuredJob.id
      pendingPaySetupAction = nil
      refreshPayJobLists(for: userId)
      refreshPayChooserDefaults(for: userId)
      pendingPaySetupDismissAction = .presentPayScreen(jobId: configuredJob.id)

      Haptics.play(.success)
      return true
    } catch {
      logger.error("Failed to complete added job pay setup: \(error.localizedDescription)")
      presentPayChooserError(error)
      return false
    }
  }

  private func openPayForSelectedJob(_ job: Job) {
    selectedPayChooserJobId = job.id
    guard payConfiguredJobIds.contains(job.id) else {
      beginPaySetup(for: job, action: .openPay)
      return
    }

    presentPayChooserPayScreen(jobId: job.id)
  }

  private func openAddPayJob() {
    presentAfterChooserDismiss(.presentAddJobSheet)
  }

  /// Presents `action` once the pay chooser sheet dismisses. When the chooser is the
  /// screen's root (deep-linked directly, so there's no sheet to dismiss), this presents
  /// immediately instead of waiting on `onDismiss`, which never fires in that mode.
  private func presentAfterChooserDismiss(_ action: PendingChooserDismissAction) {
    guard !presentsPayChooserDirectly else {
      applyChooserDismissAction(action)
      return
    }
    pendingChooserDismissAction = action
    showPayJobChooser = false
  }

  /// Presents whatever the pay chooser sheet was dismissed to make way for.
  private func handleChooserDismiss() {
    guard let action = pendingChooserDismissAction else { return }
    pendingChooserDismissAction = nil
    applyChooserDismissAction(action)
  }

  private func applyChooserDismissAction(_ action: PendingChooserDismissAction) {
    switch action {
    case .presentJobSetup(let job):
      paySetupJob = job

    case .presentAddJobSheet:
      showPayAddJobSheet = true
    }
  }

  /// Presents whatever the pay setup sheet was dismissed to make way for.
  private func handlePaySetupDismiss() {
    guard let action = pendingPaySetupDismissAction else { return }
    pendingPaySetupDismissAction = nil

    switch action {
    case .presentChooser:
      // Opened directly, the chooser is already the screen underneath.
      if !presentsPayChooserDirectly { showPayJobChooser = true }

    case .presentPayScreen(let jobId):
      presentPayChooserPayScreen(jobId: jobId)
    }
  }

  private func refreshPayJobLists(for userId: String) {
    payChooserJobs = sortJobs(jobsRepository.getActiveJobs(for: userId))
    payConfiguredJobIds = jobPaySetupStatusService.configuredJobIds(for: userId)

    payArchivedJobs = sortJobs(
      jobsRepository.getAllJobs(for: userId, includeArchived: true, includeDeleted: false)
        .filter { $0.archived_at != nil }
    )
    // The archived section hides once it is empty, so drop back to the compact sheet.
    if payArchivedJobs.isEmpty, showArchivedPayJobs {
      showArchivedPayJobs = false
      applyPayChooserDetent(archivedVisible: false)
    }

    if let selectedPayChooserJobId,
      payChooserJobs.contains(where: { $0.id == selectedPayChooserJobId }) == false
    {
      self.selectedPayChooserJobId =
        payChooserJobs.first(where: \.is_default)?.id
        ?? payChooserJobs.first?.id
      return
    }

    if selectedPayChooserJobId == nil {
      selectedPayChooserJobId =
        payChooserJobs.first(where: \.is_default)?.id
        ?? payChooserJobs.first?.id
    }
  }

  private func refreshPayChooserDefaults(for userId: String) {
    let settings = settingsRepository.getSettings(for: userId)
    let defaultJob = jobsRepository.getDefaultJob(for: userId)

    payChooserCurrency = defaultJob?.currency ?? settings?.currency ?? "kr"
    payChooserPayrollDay = defaultJob?.payroll_day ?? settings?.effectivePayrollDay ?? 15
  }

  // Same order as the job pickers elsewhere, so the order set here is the order users see.
  private func sortJobs(_ jobs: [Job]) -> [Job] {
    jobs.sorted { lhs, rhs in
      if lhs.sort_order == rhs.sort_order {
        return lhs.name.localizedCaseInsensitiveCompare(rhs.name) == .orderedAscending
      }
      return lhs.sort_order < rhs.sort_order
    }
  }

  private func clearPayChooserError() {
    payChooserError = nil
    payChooserErrorAlert = nil
  }

  private func presentPayChooserError(_ message: String, title: String? = nil) {
    let resolvedTitle = title ?? String(localized: .commonError)
    payChooserError = message
    payChooserErrorAlert = PayChooserErrorAlert(title: resolvedTitle, message: message)
  }

  private func presentPayChooserError(_ error: Error) {
    guard let message = ErrorTranslations.translate(error) else { return }
    presentPayChooserError(message, title: (error as? JobsRepositoryError)?.alertTitle)
  }

  private func movePayJobs(from source: IndexSet, to destination: Int) {
    guard let payChooserUserId else { return }

    payChooserJobs.move(fromOffsets: source, toOffset: destination)
    let orderedJobIds = payChooserJobs.map(\.id)
    Task {
      do {
        try await jobsRepository.reorderJobs(userId: payChooserUserId, orderedJobIds: orderedJobIds)
      } catch {
        presentPayChooserError(error)
        refreshPayJobLists(for: payChooserUserId)
      }
    }
  }

  private func archivePayJob(_ jobId: String) async {
    guard let payChooserUserId else {
      presentPayChooserError(String(localized: .settingsPayChooseJobErrorNotAuthenticated))
      return
    }

    clearPayChooserError()
    payJobManagementLoadingJobId = jobId
    defer { payJobManagementLoadingJobId = nil }

    do {
      try await jobsRepository.archiveJob(userId: payChooserUserId, jobId: jobId)
      refreshPayJobLists(for: payChooserUserId)
    } catch {
      presentPayChooserError(error)
    }
  }

  private func restorePayJob(_ jobId: String) async {
    guard let payChooserUserId else {
      presentPayChooserError(String(localized: .settingsPayChooseJobErrorNotAuthenticated))
      return
    }

    clearPayChooserError()
    payJobManagementLoadingJobId = jobId
    defer { payJobManagementLoadingJobId = nil }

    do {
      try await jobsRepository.restoreJob(userId: payChooserUserId, jobId: jobId)
      refreshPayJobLists(for: payChooserUserId)
    } catch {
      presentPayChooserError(error)
    }
  }

  private func preparePayJobDeletion(_ jobId: String) async {
    guard let payChooserUserId, payJobManagementLoadingJobId == nil else { return }
    clearPayChooserError()
    payJobManagementLoadingJobId = jobId
    defer { payJobManagementLoadingJobId = nil }

    do {
      let preview = try await jobsRepository.prepareJobDeletion(
        userId: payChooserUserId, jobId: jobId)
      guard self.payChooserUserId == payChooserUserId else { return }
      pendingPayChooserDeleteJob = preview
      refreshPayJobLists(for: payChooserUserId)
    } catch {
      presentPayChooserError(error)
    }
  }

  private func deletePayJob(_ preview: JobDeletionPreview) async {
    guard let payChooserUserId else {
      presentPayChooserError(String(localized: .settingsPayChooseJobErrorNotAuthenticated))
      return
    }

    clearPayChooserError()
    payJobManagementLoadingJobId = preview.jobId
    defer { payJobManagementLoadingJobId = nil }

    do {
      try await jobsRepository.deleteJob(userId: payChooserUserId, preview: preview)
      refreshPayJobLists(for: payChooserUserId)
      Haptics.play(.success)
    } catch {
      refreshPayJobLists(for: payChooserUserId)
      presentPayChooserError(error)
    }
  }

  private func setDefaultPayJob(_ jobId: String) async {
    guard let payChooserUserId else {
      presentPayChooserError(String(localized: .settingsPayChooseJobErrorNotAuthenticated))
      return
    }

    guard payConfiguredJobIds.contains(jobId) else {
      if let job = payChooserJobs.first(where: { $0.id == jobId }) {
        beginPaySetup(for: job, action: .setDefault)
      }
      return
    }

    clearPayChooserError()
    payJobManagementLoadingJobId = jobId
    defer { payJobManagementLoadingJobId = nil }

    do {
      try await jobsRepository.setDefaultJob(userId: payChooserUserId, jobId: jobId)
      selectedPayChooserJobId = jobId
      refreshPayJobLists(for: payChooserUserId)
    } catch {
      presentPayChooserError(error)
    }
  }

  private func beginPaySetup(for job: Job, action: PaySetupAction) {
    pendingPaySetupAction = action
    presentAfterChooserDismiss(.presentJobSetup(job))
  }

  private func completePaySetup(for job: Job, input: JobPaySetupInput) async -> Bool {
    clearPayChooserError()
    guard let userId = await resolvePayChooserUserId() else {
      presentPayChooserError(String(localized: .settingsPayChooseJobErrorNotAuthenticated))
      return false
    }

    do {
      let configuredJob = try await jobsRepository.completePaySetup(
        userId: userId,
        jobId: job.id,
        payrollDay: input.payrollDay,
        halfTaxMonth: input.halfTaxMonth,
        monthlyGoal: job.monthly_goal,
        baselineSnapshot: input.baselineSnapshot
      )
      refreshPayJobLists(for: userId)
      refreshPayChooserDefaults(for: userId)

      switch pendingPaySetupAction {
      case .setDefault:
        try await jobsRepository.setDefaultJob(userId: userId, jobId: configuredJob.id)
        selectedPayChooserJobId = configuredJob.id
        refreshPayJobLists(for: userId)
        pendingPaySetupAction = nil
        pendingPaySetupDismissAction = .presentChooser

      case .openPay, .none:
        selectedPayChooserJobId = configuredJob.id
        pendingPaySetupAction = nil
        pendingPaySetupDismissAction = .presentPayScreen(jobId: configuredJob.id)
      }

      Haptics.play(.success)
      return true
    } catch {
      logger.error("Failed to complete pay setup: \(error.localizedDescription)")
      presentPayChooserError(error)
      return false
    }
  }

  private func presentPayChooserPayScreen(jobId: String) {
    if !presentsPayChooserDirectly {
      showPayJobChooser = true
    }

    payChooserDetailRoute = PayChooserDetailRoute(jobId: jobId)
  }

  @ViewBuilder
  private var payJobChooserSheet: some View {
    payJobChooserNavigationStack(isPresentedAsNestedSheet: true)
      .presentationDetents([.medium, .large], selection: $payChooserPresentationDetent)
      .presentationDragIndicator(.visible)
  }

  private func payJobChooserNavigationStack(isPresentedAsNestedSheet: Bool) -> some View {
    NavigationStack {
      payChooserScreen(isPresentedAsNestedSheet: isPresentedAsNestedSheet)
        .alert(
          payChooserErrorAlert?.title ?? String(localized: .commonError),
          isPresented: payChooserErrorIsPresented
        ) {
          Button(String(localized: .commonOk)) {
            clearPayChooserError()
          }
        } message: {
          if let payChooserErrorAlert {
            Text(payChooserErrorAlert.message)
          }
        }
        .confirmationDialog(
          String(localized: .settingsPayJobActionsDeleteHistoryConfirmTitle),
          isPresented: pendingDeleteIsPresented,
          titleVisibility: .visible,
          presenting: pendingPayChooserDeleteJob
        ) { preview in
          payChooserDeleteDialogActions(preview)
        } message: { preview in
          Text(preview.confirmationMessage)
        }
        .sheet(item: $payChooserDetailRoute) { route in
          payChooserDetailSheet(route)
        }
        .simultaneousGesture(
          payChooserManagementExitGesture(isEnabled: !isPresentedAsNestedSheet)
        )
    }
    .onReceive(NotificationCenter.default.publisher(for: .workSetupDataDidChange)) { _ in
      guard let payChooserUserId else { return }
      refreshPayJobLists(for: payChooserUserId)
      refreshPayChooserDefaults(for: payChooserUserId)
    }
  }

  private var payChooserErrorIsPresented: Binding<Bool> {
    .init(
      get: { payChooserErrorAlert != nil },
      set: { if !$0 { clearPayChooserError() } }
    )
  }

  private var pendingDeleteIsPresented: Binding<Bool> {
    .init(
      get: { pendingPayChooserDeleteJob != nil },
      set: { if !$0 { pendingPayChooserDeleteJob = nil } }
    )
  }

  @ViewBuilder
  private func payChooserDeleteDialogActions(_ preview: JobDeletionPreview) -> some View {
    Button(String(localized: .settingsPayJobActionsDeleteHistory), role: .destructive) {
      pendingPayChooserDeleteJob = nil
      Task {
        await deletePayJob(preview)
      }
    }

    Button(role: .cancel) {
      pendingPayChooserDeleteJob = nil
    } label: {
      Text(.commonCancel)
    }
  }

  private func payChooserScreen(isPresentedAsNestedSheet: Bool) -> some View {
    List {
      Group {
        payChooserJobsSection

        if !payArchivedJobs.isEmpty {
          archivedPayJobsSection
        }

        if let payChooserError {
          Section {
            Text(payChooserError)
              .font(.tidexFootnote)
              .foregroundStyle(Color.tidexError)
              .announcesToVoiceOver(payChooserError)
          }
        }
      }
      .listRowBackground(Color.tidexSurfacePrimary)
    }
    .tidexListBackground()
    .navigationTitle(String(localized: .settingsPayManageJobsTitle))
    .navigationBarTitleDisplayMode(.inline)
    .toolbar {
      ToolbarItem(placement: .cancellationAction) {
        Button(
          isPresentedAsNestedSheet
            ? String(localized: .commonCancel) : String(localized: .commonDone)
        ) {
          if isPresentedAsNestedSheet {
            showPayJobChooser = false
          } else {
            dismiss()
          }
        }
      }
      // Rows use touch and hold for their context menu, so reordering goes through Edit.
      if payChooserJobs.count > 1 {
        ToolbarItem(placement: .primaryAction) {
          EditButton()
        }
      }
    }
  }

  private var payChooserJobsSection: some View {
    let defaultJob = payChooserJobs.first(where: \.is_default)  // swiftlint:disable:this explicit_type_interface

    return Section {
      if payChooserJobs.isEmpty {
        Text(.settingsPayChooseJobEmpty)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextSecondary)
      } else {
        ForEach(payChooserJobs, id: \.id) { job in
          payChooserWorkplaceRow(job, isDefault: job.id == defaultJob?.id)
        }
        .onMove(perform: movePayJobs)
      }

      Button {
        openAddPayJob()
      } label: {
        Label {
          Text(.settingsPayAddJobCta)
            .foregroundStyle(Color.tidexBlueText)
        } icon: {
          Image(systemName: "plus.circle.fill")
            .foregroundStyle(Color.tidexBlueText)
        }
        .font(.tidexBodyMedium)
      }
    } footer: {
      if !payChooserJobs.isEmpty {
        Text(.settingsPayManageJobsFooter)
      }
    }
  }

  private func payChooserDetailSheet(_ route: PayChooserDetailRoute) -> some View {
    NavigationStack {
      PaySettingsView(initialJobId: route.jobId)
        .toolbarRole(.editor)
    }
    .contentShape(Rectangle())
    .simultaneousGesture(payChooserDetailExitGesture)
    .presentationDetents([.large])
    .presentationDragIndicator(.visible)
  }

  private var payChooserDetailExitGesture: some Gesture {
    DragGesture(minimumDistance: 24, coordinateSpace: .local)
      .onEnded { value in
        guard isLayoutDirectionExitSwipe(value) else { return }

        payChooserDetailRoute = nil
      }
  }

  private func payChooserManagementExitGesture(isEnabled: Bool) -> some Gesture {
    DragGesture(minimumDistance: 24, coordinateSpace: .local)
      .onEnded { value in
        guard isEnabled, isLayoutDirectionExitSwipe(value) else { return }

        dismiss()
      }
  }

  private func isLayoutDirectionExitSwipe(_ value: DragGesture.Value) -> Bool {
    let horizontalDistance = value.translation.width
    let verticalDistance = abs(value.translation.height)
    let predictedHorizontalDistance = value.predictedEndTranslation.width
    let directionMultiplier: CGFloat = layoutDirection == .rightToLeft ? -1 : 1
    let exitDistance = horizontalDistance * directionMultiplier
    let predictedExitDistance = predictedHorizontalDistance * directionMultiplier

    return exitDistance > 64
      && predictedExitDistance > 110
      && exitDistance > verticalDistance * 1.4
  }

  private var archivedPayJobsSection: some View {
    Section {
      DisclosureGroup(
        isExpanded: Binding(
          get: { showArchivedPayJobs },
          set: { isVisible in
            withAnimation(reduceMotion ? nil : .spring(response: 0.28, dampingFraction: 0.86)) {
              showArchivedPayJobs = isVisible
              applyPayChooserDetent(archivedVisible: isVisible)
            }
          }
        )
      ) {
        ForEach(payArchivedJobs, id: \.id) { job in
          payChooserArchivedJobRow(job)
        }
      } label: {
        archivedPayJobsLabel
      }
      .tint(.tidexTextMuted)
    }
  }

  private var archivedPayJobsLabel: some View {
    Label {
      HStack(spacing: Spacing.sm) {
        Text(.settingsPayManageJobsArchivedTitle)
          .foregroundStyle(Color.tidexTextSecondary)

        Spacer(minLength: Spacing.sm)

        Text(payArchivedJobs.count, format: .number)
          .foregroundStyle(Color.tidexTextMuted)
          .monospacedDigit()
      }
    } icon: {
      Image(systemName: "archivebox")
        .foregroundStyle(Color.tidexTextMuted)
    }
    .font(.tidexBodyMedium)
  }

  private func payChooserWorkplaceRow(_ job: Job, isDefault: Bool) -> some View {
    Button {
      openPayForSelectedJob(job)
    } label: {
      HStack(spacing: Spacing.sm) {
        TidexValueRow {
          WorkplaceNameText(
            name: job.name,
            colorHex: job.color,
            font: .tidexBodyMedium,
            fallbackBadgeColor: .tidexBlue,
            lineLimit: nil,
            badgeCornerRadius: CornerRadius.md,
            badgeHorizontalPadding: Spacing.sm,
            badgeVerticalPadding: Spacing.xs
          )
        } value: {
          JobStatusBadges(
            isDefault: isDefault,
            requiresPaySetup: !payConfiguredJobIds.contains(job.id)
          )
        }
        ProfileDisclosureChevron()
          .frame(minWidth: 20, minHeight: 20)
          .tidexBusyLabel(payJobManagementLoadingJobId == job.id, tint: .tidexBlueText)
      }
      .contentShape(Rectangle())
    }
    .accessibilityValue(
      payJobManagementLoadingJobId == job.id ? Text(.commonLoading) : Text(verbatim: "")
    )
    .swipeActions(edge: .trailing, allowsFullSwipe: false) {
      activePayJobActions(job)
    }
    .contextMenu {
      activePayJobActions(job)
    }
  }

  private func payChooserArchivedJobRow(_ job: Job) -> some View {
    HStack(spacing: Spacing.sm) {
      WorkplaceNameText(
        name: job.name,
        colorHex: job.color,
        font: .tidexBodyMedium,
        fallbackBadgeColor: .tidexBlue,
        lineLimit: nil
      )

      Spacer(minLength: Spacing.sm)

      Color.clear.frame(width: 20, height: 20)
        .overlay {
          if payJobManagementLoadingJobId == job.id {
            ProgressView()
              .controlSize(.small)
              .accessibilityLabel(Text(.commonLoading))
          }
        }
    }
    .swipeActions(edge: .trailing, allowsFullSwipe: false) {
      archivedPayJobActions(job)
    }
    .contextMenu {
      archivedPayJobActions(job)
    }
  }

  @ViewBuilder
  private func activePayJobActions(_ job: Job) -> some View {
    if !job.is_default {
      Button {
        Task {
          await setDefaultPayJob(job.id)
        }
      } label: {
        Label(
          String(localized: .settingsPayJobActionsSetDefault),
          systemImage: "checkmark.circle"
        )
      }
      .tint(.tidexBlue)
      .disabled(payJobManagementLoadingJobId != nil)
    }

    if payChooserJobs.count > 1, !job.is_default {
      Button {
        Task {
          await archivePayJob(job.id)
        }
      } label: {
        Label(
          String(localized: .settingsPayJobActionsArchive),
          systemImage: "archivebox"
        )
      }
      .tint(.tidexTextMuted)
      .disabled(payJobManagementLoadingJobId != nil)
    }
  }

  @ViewBuilder
  private func archivedPayJobActions(_ job: Job) -> some View {
    Button {
      Task {
        await restorePayJob(job.id)
      }
    } label: {
      Label(
        String(localized: .settingsPayManageJobsRestore),
        systemImage: "arrow.uturn.backward.circle"
      )
    }
    .tint(.tidexBlue)
    .disabled(payJobManagementLoadingJobId != nil)

    Button(role: .destructive) {
      Task {
        await preparePayJobDeletion(job.id)
      }
    } label: {
      Label(
        String(localized: .settingsPayJobActionsDeleteHistory),
        systemImage: "trash"
      )
    }
    .disabled(payJobManagementLoadingJobId != nil)
  }
}

// MARK: - Preview

#Preview {
  SettingsView()
    .environment(AppCoordinator.shared)
}
