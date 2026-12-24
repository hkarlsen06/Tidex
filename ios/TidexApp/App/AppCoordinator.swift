import ClerkKit
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable conditional_returns_on_newline cyclomatic_complexity discouraged_none_name
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable discouraged_optional_collection enum_case_associated_values_count explicit_acl
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable explicit_enum_raw_value explicit_top_level_acl explicit_type_interface file_length
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable function_body_length line_length multiline_arguments_brackets no_grouping_extension
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable no_magic_numbers prefixed_toplevel_constant type_body_length
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable sorted_imports type_contents_order
import Combine
import Foundation
import Observation
import UIKit
import os

private let launchLog = Logger(subsystem: "no.tidex.app", category: "Launch")

/// Central coordinator for app-wide authentication state and navigation
/// Manages the flow: Splash -> Login -> Terms (if needed) -> Dashboard
///
/// This is the single source of truth for auth state in the app.
/// It listens to Clerk auth events and handles all navigation transitions.
/// Individual services (like `AuthService`) perform auth operations but don't
/// duplicate state listening - they rely on this coordinator for state management.
///
/// Also triggers SyncCoordinator after authentication and on foreground.
@MainActor
@Observable
final class AppCoordinator {
  static let shared = AppCoordinator()
  /// UserDefaults key for the cached startup tab, read by `MainTabView` before settings load.
  static let startupTabCacheKey = "defaultStartupTab"

  // MARK: - Navigation State

  enum AppState: Equatable, Sendable {
    case loading  // Initial app load, checking session
    case sessionUnavailable  // The SDK has a session, but its identity needs remote verification
    case unauthenticated  // No valid session, show login
    case termsRequired  // User needs to accept updated terms
    case authenticated  // Fully authenticated, show main app
  }

  private(set) var appState: AppState = .loading

  // MARK: - Deep Link Navigation State

  /// Pending deep link navigation to execute after authentication/tab setup
  var pendingDeepLink: DeepLink?

  /// Action to take when opening a shift deeplink
  enum ShiftDeepLinkAction: String, Equatable {
    case open  // Open shift details sheet (default behavior)
    case highlight  // Just highlight/navigate to the date in calendar, no sheet
  }

  /// Change info from notification payload for highlighting
  struct ShiftChange: Equatable {
    let shiftId: String
    let date: String
    let op: String  // "added", "updated", "deleted"
  }

  /// Supported deep link types
  enum DeepLink: Equatable {
    case shifts(dates: [String]?, shiftIds: [String]?, action: ShiftDeepLinkAction)  // Navigate to shifts view, optionally filtering dates/shifts
    case sharing(sharerId: String?, highlightDates: [String]?, changes: [ShiftChange]?)  // Navigate to sharing tab, select sharer, highlight specific shifts
    case sharingManage(highlightUserId: String?)  // Open a friend's profile, or the add friend sheet
    case friendChat(
      threadId: String,
      messageId: String?,
      senderUserId: String?,
      typingUserId: String?,
      navigationRequestId: UUID?
    )  // Navigate to a direct friend chat thread
    case addShift(mode: AddShiftMode?, date: String?)  // Navigate to Add Shift, optionally selecting a mode/date
    case settings(destination: SettingsDeepLinkDestination?)  // Open settings, optionally at a subpage
    case feedback  // Navigate to feedback settings (for users receiving response)
    case adminFeedback  // Navigate to admin panel with feedback tab (for admins receiving new feedback)
    case adminReport(reportId: String?)  // Open admin panel on reports tab and optionally select a report
    case clockOut  // Open Home and clock out like its Clock out button
    case invite(inviterId: String)  // Ask before sharing my shifts with the user who sent the link
  }

  enum SettingsDeepLinkDestination: Equatable {
    case profile
    case security
    case notifications
    case appearance
    case pay(jobId: String?)
    case recurringShifts
    case calendarSync
    case data
    case feedback
    case admin
  }

  // MARK: - Terms Acceptance State

  /// Whether this is an update to terms (user previously accepted older version)
  private(set) var isTermsUpdate: Bool = false

  // MARK: - User Profile State

  /// Current user's ID (lowercase UUID string)
  private(set) var userId: String? {
    didSet {
      if oldValue != userId {
        resetPayrollCaches()
        if let userId {
          CalendarSubscriptionStore.shared.prepareForUser(userId, replacing: oldValue)
          if oldValue != nil { ShiftCompletionCelebrationManager.shared.resetForUserChange() }
        }
      }
      syncFriendsRealtimeForCurrentUser()
    }
  }

  // MARK: - User ID Access Errors

  /// Error thrown when user ID is required but not available
  enum UserIdError: Error, LocalizedError {
    case notAuthenticated

    var errorDescription: String? {
      switch self {
      case .notAuthenticated:
        return String(localized: .commonErrorNotAuthenticated)
      }
    }
  }

  // MARK: - Safe User ID Access

  /// Safely get the current user ID, or nil if not authenticated
  /// Use this when the operation can gracefully handle a missing user ID
  func getCurrentUserId() -> String? {
    return userId
  }

  /// Get the current user ID, throwing an error if not authenticated
  /// Use this when the operation requires a valid user ID to proceed
  /// - Throws: `UserIdError.notAuthenticated` if no user is logged in
  /// - Returns: The current user's ID
  func requireUserId() throws -> String {
    guard let currentUserId = userId else {
      throw UserIdError.notAuthenticated
    }
    return currentUserId
  }

  /// User's display name (for the profile tab)
  private(set) var userDisplayName: String = ""
  /// User's profile picture URL (for the profile tab)
  private(set) var userAvatarUrl: String?
  /// Whether the user has already completed onboarding (from Supabase user metadata)
  private(set) var hasFinishedOnboardingRemotely: Bool = false

  // MARK: - Sync State

  /// Whether this account has completed a full sync, rather than only finishing an attempt.
  var initialSyncComplete: Bool {
    SyncStatusManager.shared.hasCompletedInitialSync(for: userId)
  }
  private(set) var initialSyncNeedsLocalReload = true

  // MARK: - Dependencies

  private let authService: AuthService
  private let settingsService: SettingsService
  private let syncCoordinator: SyncCoordinator

  // MARK: - Private

  @ObservationIgnored private var authStateTask: Task<Void, Never>?
  @ObservationIgnored private var legacyExchangeRetryTask: Task<Void, Never>?
  @ObservationIgnored private var friendsRealtimeTask: Task<Void, Never>?
  @ObservationIgnored private var appActiveObserver: AnyCancellable?
  @ObservationIgnored private var backgroundTasks: [UUID: Task<Void, Never>] = [:]
  @ObservationIgnored private var foregroundTask: Task<Void, Never>?
  @ObservationIgnored private var didReceiveInitialSession = false
  /// The sign-in check that is running. A check releases only its own token, because the
  /// launch timeout can release it early and let a second check start.
  @ObservationIgnored private var authStateUpdateToken: UUID?
  /// Why this app is signing out, so the signedOut event that follows counts as expected.
  @ObservationIgnored private var signOutInProgress: SignOutCause?

  private enum SignOutCause {
    case user
    case revokedSession
  }
  /// Set when the terms check could not reach the manifest. Cleared by `recheckTermsIfPending`.
  @ObservationIgnored private var isTermsRecheckPending = false

  // MARK: - Initialization

  private init(
    authService: AuthService? = nil,
    settingsService: SettingsService? = nil,
    syncCoordinator: SyncCoordinator? = nil
  ) {
    launchLog.info("[Launch] AppCoordinator.init START")
    self.authService = authService ?? AuthService.shared
    self.settingsService = settingsService ?? SettingsService.shared
    self.syncCoordinator = syncCoordinator ?? SyncCoordinator.shared
    #if DEBUG
      if AppStoreScreenshotFixture.isActive {
        userId = AppStoreScreenshotFixture.userId
        userDisplayName = AppStoreScreenshotFixture.displayName
        userAvatarUrl = AppStoreScreenshotFixture.avatarURL
        appState = .authenticated
        if !AppStoreScreenshotFixture.simulatesFailedInitialSync {
          SyncStatusManager.shared.recordSyncResult(
            SyncResult(outcome: .completed), reason: .appLaunch,
            userId: AppStoreScreenshotFixture.userId, tables: SyncTable.allCases,
            generation: SyncStatusManager.shared.initialSyncGeneration)
        }
        hasFinishedOnboardingRemotely = true
        return
      }
    #endif
    AuthDiagnosticsReporter.shared.record(
      .appLaunch,
      appState: String(describing: appState),
      metadata: [
        "did_receive_initial_session": .bool(didReceiveInitialSession),
        "is_updating_auth_state": .bool(authStateUpdateToken != nil),
        "launch_session_timeout_count": .integer(currentLaunchSessionTimeoutCount()),
      ]
    )
    setupAuthStateListener()
    setupFriendsRealtimeLifecycle()
    setupMaxLoadingTimeout()
    launchLog.info("[Launch] AppCoordinator.init END")
  }

  isolated deinit {
    authStateTask?.cancel()
    friendsRealtimeTask?.cancel()
    appActiveObserver?.cancel()
    backgroundTasks.values.forEach { $0.cancel() }
    foregroundTask?.cancel()
  }

  private func setupFriendsRealtimeLifecycle() {
    appActiveObserver = NotificationCenter.default
      .publisher(for: .tidexDidBecomeActive)
      .sink { _ in
        Task { @MainActor in
          await FriendsMessagingRealtimeCoordinator.shared.handleAppDidBecomeActive()
          if let userId = self.userId, !userId.isEmpty {
            await SyncRevisionWatcher.shared.start(userId: userId)
          }
        }
      }
  }

  private func syncFriendsRealtimeForCurrentUser() {
    let currentUserId = userId
    friendsRealtimeTask?.cancel()
    friendsRealtimeTask = Task { @MainActor in
      guard !Task.isCancelled else { return }
      if let currentUserId, !currentUserId.isEmpty {
        await FriendsMessagingRealtimeCoordinator.shared.startForAuthenticatedUser(
          viewerUserId: currentUserId
        )
        // After messaging, whose start can sign the shared client out when the user changed.
        await SyncRevisionWatcher.shared.start(userId: currentUserId)
      } else {
        SyncRevisionWatcher.shared.stop()
        await FriendsMessagingRealtimeCoordinator.shared.stopForAuthenticatedUser()
      }
    }
  }

  // MARK: - Launch Timeouts

  /// Timeout for the sign-in and terms network checks (in nanoseconds)
  /// If these checks hang (slow network, unresponsive server), fall back to .authenticated
  private static let authCheckTimeout: UInt64 = 10_000_000_000  // 10 seconds

  /// Hard maximum time the app can stay in .loading state (in nanoseconds)
  /// After this, force a transition out regardless of what's pending
  private static let maxLoadingTimeout: UInt64 = 15_000_000_000  // 15 seconds

  /// Number of repeated launch/session timeouts before we force a stable fallback state.
  private static let launchSessionTimeoutRecoveryThreshold = 3
  private static let launchSessionTimeoutCountKey = "auth.launch_session_timeout_count"

  /// Hard deadline: if the app is still in .loading after maxLoadingTimeout,
  /// force a transition out. Prefers .authenticated when a local session exists
  /// (preserving offline usage) and only falls back to .unauthenticated when
  /// there is genuinely no session.
  private func setupMaxLoadingTimeout() {
    runTrackedTask { [weak self] in
      try? await Task.sleep(for: .nanoseconds(Int64(Self.maxLoadingTimeout)))
      guard let self, !Task.isCancelled, appState == .loading else { return }
      // Not tracked, for the reason in leaveLoadingAfterTimeout.
      Task { @MainActor [weak self] in await self?.leaveLoadingAfterTimeout() }
    }
  }

  /// Runs outside the tracked tasks, so a sign-out that cancels them can't cut this short
  /// halfway. Sign-out can still cancel the wait before this.
  private func leaveLoadingAfterTimeout() async {
    guard appState == .loading else { return }
    authStateUpdateToken = nil

    // At the deadline a second remote lookup can add another 20 seconds.
    if let session = AuthSessionManager.shared.localPresentationSession() {
      launchLog.error("[Launch] Hard loading timeout (15s) – proceeding to authenticated")
      AuthDiagnosticsReporter.shared.rememberAuthenticatedUserId(session.normalizedUserId)
      await enterAuthenticatedState(session: session)
    } else if Clerk.shared.session != nil {
      appState = .sessionUnavailable
    } else {
      launchLog.error(
        "[Launch] Hard loading timeout (15s) – no session, forcing unauthenticated")
      AuthDiagnosticsReporter.shared.record(
        .forcedUnauthenticated,
        severity: .error,
        appState: String(describing: appState),
        metadata: [
          "reason": .string("hard_loading_timeout"),
          "timeout_ms": .integer(Int(Self.maxLoadingTimeout / 1_000_000)),
          "did_receive_initial_session": .bool(didReceiveInitialSession),
          "is_updating_auth_state": .bool(authStateUpdateToken != nil),
          "launch_session_timeout_count": .integer(currentLaunchSessionTimeoutCount()),
        ]
      )
      appState = .unauthenticated
    }
  }

  // MARK: - Auth State Listener

  private func setupAuthStateListener() {
    authStateTask = Task { [weak self] in
      // Route an existing local identity before refreshing its server profile.
      await self?.handleInitialSession()
      launchLog.info("[Launch] AppCoordinator Clerk auth events loop entered")
      for await event in Clerk.shared.auth.events {
        guard let self else { return }
        switch event {
        case .signInCompleted, .signUpCompleted:
          legacyExchangeRetryTask?.cancel()
          recordAuthStateEvent("signed_in", hasSession: true)
          // A manual sign-in replaces any GoTrue session the exchange could not use.
          if LegacySessionExchange.hasLegacySession {
            await LegacySessionExchange.discardLegacySession()
          }
          // Skip if already authenticated or in terms flow to prevent duplicate checks
          guard appState != .authenticated, appState != .termsRequired else { break }
          await checkSignInAndUpdateState()
          // The foreground before the sign-in found nobody to record.
          if appState == .authenticated || appState == .termsRequired {
            Task { await AppActivityReporter.record(signedIn: true) }
          }

        case .signedOut, .accountDeleted, .sessionChanged(_, .none):
          handleSignedOutEvent()

        case .tokenRefreshed:
          if appState == .sessionUnavailable {
            await checkSession()
            continue
          }
          // A launch without network can leave userId unset. Finish it now that the
          // refresh worked.
          if userId == nil, appState == .authenticated {
            await updateUserProfile()
          }

        default:
          break
        }
      }
    }
  }

  /// Routes the app at launch. A GoTrue session left by version N is exchanged for a Clerk
  /// session first, so updating keeps the user signed in.
  private func handleInitialSession() async {
    var exchangeOutcome: LegacySessionExchange.Outcome?
    if legacySessionLaunchStep() == .exchange {
      let outcome = await LegacySessionExchange.run()
      exchangeOutcome = outcome
      AuthDiagnosticsReporter.shared.record(
        .authStateChanged,
        severity: outcome == .failed ? .warning : .info,
        appState: String(describing: appState),
        authEvent: "legacy_session_exchange",
        metadata: ["outcome": .string(String(describing: outcome))]
      )
    }
    // A sign-in by hand can finish while the exchange waits, before the events loop listens,
    // and the app can quit between the ticket sign-in and its discard.
    if legacySessionLaunchStep() == .discard {
      LegacySessionExchange.discardLeftoverSession()
    }
    didReceiveInitialSession = true
    recordAuthStateEvent("initial_session", hasSession: Clerk.shared.session != nil)

    guard Clerk.shared.session != nil else {
      AuthDiagnosticsReporter.shared.record(
        .initialSessionMissing,
        severity: AuthDiagnosticsReporter.shared.hasRememberedAuthenticatedUserId
          ? .warning : .info,
        appState: String(describing: appState),
        authEvent: "initial_session"
      )
      await AssistantSpotlight.removeAll()
      appState = .unauthenticated
      if exchangeOutcome == .retryLater { retryLegacyExchange() }
      return
    }
    resetLaunchSessionTimeoutCount()
    if let session = AuthSessionManager.shared.localPresentationSession() {
      AuthDiagnosticsReporter.shared.rememberAuthenticatedUserId(session.normalizedUserId)
      await checkTermsAndUpdateState(initialSession: session, allowProactiveRefresh: false)
    } else {
      // Signed in to Clerk, but the Tidex user was never resolved on this device, as after
      // the exchange. That needs the network.
      await checkSignInAndUpdateState()
    }
  }

  private func legacySessionLaunchStep() -> LegacySessionExchange.LaunchStep {
    LegacySessionExchange.launchStep(
      hasClerkSession: Clerk.shared.session != nil,
      hasLegacySession: LegacySessionExchange.hasLegacySession)
  }

  /// An update installed offline could not exchange the GoTrue session at launch. Try again
  /// every 15 seconds while the sign-in screen shows. A sign-in by ticket reaches the events
  /// loop as `signInCompleted`, which routes into the app.
  private func retryLegacyExchange() {
    legacyExchangeRetryTask?.cancel()
    legacyExchangeRetryTask = Task { [weak self] in
      while !Task.isCancelled {
        try? await Task.sleep(for: .seconds(15))
        guard let self, appState == .unauthenticated, Clerk.shared.session == nil,
          LegacySessionExchange.hasLegacySession
        else { return }
        if await LegacySessionExchange.run() != .retryLater { return }
      }
    }
  }

  /// Clerk ended the session, by a sign-out here or because the server revoked it.
  private func handleSignedOutEvent() {
    let isExpectedSignOut = signOutInProgress != nil || appState == .unauthenticated
    AuthDiagnosticsReporter.shared.record(
      .signedOutReceived,
      severity: isExpectedSignOut ? .info : .warning,
      userId: userId,
      appState: String(describing: appState),
      authEvent: "signed_out",
      metadata: [
        "is_user_initiated_sign_out_in_progress": .bool(signOutInProgress == .user),
        "is_expected_sign_out": .bool(isExpectedSignOut),
      ]
    )
    guard !isExpectedSignOut else {
      applySignedOutState()
      return
    }
    // On the terms screen at launch the profile hasn't loaded and userId is nil. The stored
    // user still names the owner until the cleanup below forgets it.
    let signedOutUserId = Self.signOutUserId(
      current: userId, local: nil,
      offlineFallback: { AuthSessionManager.shared.lastResolvedUserId })
    runTrackedTask { [weak self] in
      guard let self else { return }
      // The server calls need a session, but the device-local cleanup still applies.
      await clearSignedOutDeviceState()
      // The local store stays, so mark whose it is. A different user signing in wipes it.
      retainLocalData(for: signedOutUserId)
      applySignedOutState()
    }
  }

  // MARK: - Sign-In Check

  /// Resolves the user after a sign-in and routes to terms or the main app.
  /// `authStateUpdateToken` keeps a second check from running beside it.
  /// Wraps the actual check in a timeout to prevent hanging on slow/unresponsive networks.
  private func checkSignInAndUpdateState() async {
    // Prevent concurrent state updates from timeout vs auth listener race
    guard authStateUpdateToken == nil else { return }
    let token = UUID()
    authStateUpdateToken = token
    defer { if authStateUpdateToken == token { authStateUpdateToken = nil } }

    // The first sign-in on this device resolves the Tidex user, which the wipe check needs.
    _ = await AuthSessionManager.shared.getSessionOrLocal()
    guard authStateUpdateToken == token else { return }
    await discardRetainedLocalDataIfUserChanged()
    guard authStateUpdateToken == token else { return }

    let stateBeforeCheck = appState
    let didComplete = await withTaskGroup(of: Bool.self) { group in
      group.addTask {
        await self.checkTermsAndUpdateState()
        return true
      }
      group.addTask {
        try? await Task.sleep(for: .nanoseconds(Int64(Self.authCheckTimeout)))
        return false
      }
      let result = await group.next() ?? false
      group.cancelAll()
      return result
    }

    guard authStateUpdateToken == token, !didComplete else { return }
    // The terms check may have been cut short. Check again on the next foreground.
    isTermsRecheckPending = true

    // The task group waits for the cancelled check, and its error fallbacks usually route
    // on their own. Routing again would repeat the profile load and the initial sync.
    guard appState == stateBeforeCheck || appState == .loading else { return }

    // Preserve the SDK session after a timeout. Presentation still requires a current
    // identity or the owner's local session.
    launchLog.error("[Launch] Auth check timed out after 10s, proceeding to authenticated")
    let session = await AuthSessionManager.shared.getSessionOrLocal()
    guard authStateUpdateToken == token else { return }
    await enterAuthenticatedState(session: session)
  }

  // MARK: - Terms Acceptance Check

  /// Check if user needs to accept updated terms
  /// Uses cached/fallback version for immediate check, then verifies in background
  private func checkTermsAndUpdateState(
    initialSession: AuthSession? = nil,
    allowProactiveRefresh: Bool = true
  ) async {
    let updateToken = authStateUpdateToken
    do {
      let session: AuthSession
      if let initialSession {
        session = initialSession
      } else {
        // Use AuthSessionManager to prevent concurrent refresh race conditions
        session = try await AuthSessionManager.shared.getSession(
          allowProactiveRefresh: allowProactiveRefresh
        )
      }
      let user = session.user
      AuthDiagnosticsReporter.shared.rememberAuthenticatedUserId(session.normalizedUserId)
      AuthSessionManager.shared.publishSessionToSharedKeychain(session)

      let termsAcceptedAt = user.termsAcceptedAt

      // Quick sync check with cached/fallback version - doesn't block on API
      var needsReAcceptanceImmediate = TermsVersion.needsTermsReAcceptance(termsAcceptedAt)

      // The fallback version is only a guess. A user who accepted before and can't reach
      // the manifest would be stuck on a screen that needs the network, so let them in
      // and check again once online.
      if needsReAcceptanceImmediate, termsAcceptedAt != nil {
        if let live = await TermsVersion.needsTermsReAcceptanceIfReachable(termsAcceptedAt) {
          needsReAcceptanceImmediate = live
        } else {
          needsReAcceptanceImmediate = false
          isTermsRecheckPending = true
        }
        // The launch watchdog and retry route outside the auth listener, so a sign-out can land
        // during the await above. It has already routed the app.
        guard AuthSessionManager.shared.localSession() != nil else { return }
      }

      guard authStateUpdateToken == updateToken,
        AuthSessionManager.shared.isCurrentForPresentation(session)
      else { return }
      if needsReAcceptanceImmediate {
        // User definitely needs to accept terms (based on cached/fallback version)
        self.isTermsUpdate = termsAcceptedAt != nil
        self.appState = .termsRequired
      } else {
        // Terms appear up to date - proceed to authenticated immediately
        launchLog.info("[Launch] AppCoordinator → .authenticated")
        AuthDiagnosticsReporter.shared.record(
          .authenticated,
          userId: session.normalizedUserId,
          appState: String(describing: self.appState),
          metadata: AuthDiagnosticsReporter.shared.sessionMetadata(
            session,
            source: "terms_check_authenticated"
          ).merging([
            "terms_accepted_at_present": .bool(termsAcceptedAt != nil),
            "needs_terms_reacceptance_immediate": .bool(needsReAcceptanceImmediate),
          ]) { current, _ in current }
        )
        await enterAuthenticatedState(session: session)

        // Check in background if API has a newer terms version
        // This handles the case where terms were updated but we're using stale cache
        self.checkTermsVersionInBackground(termsAcceptedAt: termsAcceptedAt)
      }
    } catch {
      guard authStateUpdateToken == updateToken else { return }
      // If we can't check terms, proceed to authenticated and let backend handle it
      let session = await AuthSessionManager.shared.getSessionOrLocal(
        allowProactiveRefresh: allowProactiveRefresh
      )
      guard authStateUpdateToken == updateToken else { return }
      if let session {
        AuthDiagnosticsReporter.shared.rememberAuthenticatedUserId(session.normalizedUserId)
      }
      await enterAuthenticatedState(session: session)
    }
  }

  /// Publishes the known local identity and starts sync together. A fresh profile is still
  /// required before presenting an impersonated account or an identity not stored locally.
  private func enterAuthenticatedState(session: AuthSession?) async {
    guard let session else {
      appState = Self.stateWithoutTidexSession(hasClerkSession: Clerk.shared.session != nil)
      return
    }
    guard AuthSessionManager.shared.isCurrentForPresentation(session) else { return }
    let user = session.user
    // Load onboarding state before the state change so post-auth onboarding doesn't flash.
    loadOnboardingStateFromUser(user)
    SyncStatusManager.shared.resetInitialSync()
    if let local = AuthSessionManager.shared.localPresentationSession(),
      local.normalizedUserId == user.normalizedId
    {
      await discardRetainedLocalDataIfUserChanged()
      guard AuthSessionManager.shared.isCurrentForPresentation(session) else {
        return
      }
      applyUserProfile(user)
      appState = .authenticated
      triggerInitialSync(userId: user.normalizedId)
      startAuthenticatedUserServices(userId: user.normalizedId)
      runTrackedTask { [weak self] in
        await self?.updateUserProfile(startInitialSync: false)
      }
      return
    }
    guard Clerk.shared.session != nil else { return }
    applyUserProfile(user)
    appState = .authenticated
    triggerInitialSync(userId: user.normalizedId)
    startAuthenticatedUserServices(userId: user.normalizedId)
  }

  /// Background check for terms version update
  /// Fetches latest version from API and transitions to termsRequired if needed
  private func checkTermsVersionInBackground(termsAcceptedAt: String?) {
    runTrackedTask { [weak self] in
      // Fetch latest terms version from API (this may take time on slow networks)
      let needsReAcceptance = await TermsVersion.needsTermsReAcceptanceIfReachable(termsAcceptedAt)

      // Check cancellation after async operation to avoid stale state updates
      guard let self, !Task.isCancelled else { return }

      // Offline: the fallback version must not gate the app. Check again when online.
      guard let needsReAcceptance else {
        isTermsRecheckPending = true
        return
      }

      // Only transition if we're still authenticated and terms are actually needed
      if needsReAcceptance, appState == .authenticated {
        isTermsUpdate = termsAcceptedAt != nil
        appState = .termsRequired
      }
    }
  }

  /// Runs the terms check that was skipped because the manifest was unreachable.
  private func recheckTermsIfPending() {
    guard isTermsRecheckPending, appState == .authenticated else { return }
    isTermsRecheckPending = false
    let termsAcceptedAt = AuthSessionManager.shared.localSession()?.user.termsAcceptedAt
    checkTermsVersionInBackground(termsAcceptedAt: termsAcceptedAt)
  }

  /// Cancel all tracked background tasks
  /// Called during sign out to prevent stale state updates
  private func cancelAllBackgroundTasks() {
    backgroundTasks.values.forEach { $0.cancel() }
    backgroundTasks.removeAll()
    cancelForegroundWork()
  }

  /// Runs work on the main actor that sign-out can cancel. Keep the work inside this
  /// task: a `Task {}` started from the closure would keep running after cancellation.
  private func runTrackedTask(_ operation: @escaping @MainActor @Sendable () async -> Void) {
    let id = UUID()
    // Runs after this method returns, because both are on the main actor.
    backgroundTasks[id] = Task { @MainActor [weak self] in
      await operation()
      self?.backgroundTasks[id] = nil
    }
  }

  private func isLaunchSessionTimeoutError(_ error: Error) -> Bool {
    guard let timeoutError = error as? AuthSessionManagerError else { return false }
    switch timeoutError {
    case .sessionFetchTimedOut, .refreshTimedOut:
      return true
    case .notSignedIn:
      return false
    }
  }

  private func incrementLaunchSessionTimeoutCount() -> Int {
    let current = UserDefaults.standard.integer(forKey: Self.launchSessionTimeoutCountKey)
    let updated = current + 1
    UserDefaults.standard.set(updated, forKey: Self.launchSessionTimeoutCountKey)
    return updated
  }

  private func resetLaunchSessionTimeoutCount() {
    UserDefaults.standard.removeObject(forKey: Self.launchSessionTimeoutCountKey)
  }

  /// After repeated launch-time auth session timeouts, force a stable fallback state.
  /// Timeouts can be transient, so avoid destructive cache/session purges here.
  private func handleRepeatedLaunchSessionTimeoutIfNeeded(previousState: AppState = .loading)
    -> Bool
  {
    let timeoutCount = incrementLaunchSessionTimeoutCount()
    guard timeoutCount >= Self.launchSessionTimeoutRecoveryThreshold else {
      return false
    }

    launchLog.error(
      "[Launch] Repeated auth session timeouts (\(timeoutCount)); forcing stable fallback state"
    )

    applyRecoverableAuthFailureFallback(previousState: previousState)
    resetLaunchSessionTimeoutCount()
    return true
  }

  /// Recover from transient auth/session failures without forcing a destructive sign-out.
  /// Only the owner's local identity can restore authenticated state after a failure.
  private func applyRecoverableAuthFailureFallback(previousState: AppState) {
    let fallbackState = Self.recoverableAuthState(
      previousState: previousState, currentUserId: userId,
      localUserId: AuthSessionManager.shared.localPresentationSession()?.normalizedUserId,
      hasSession: Clerk.shared.session != nil
    )

    if self.appState != fallbackState {
      launchLog.warning(
        "[Auth] Recoverable session failure; transitioning \(String(describing: self.appState)) -> \(String(describing: fallbackState))"
      )
      self.appState = fallbackState
    }
  }

  /// Where the app goes when no Tidex user could be loaded. Over a session Clerk still holds,
  /// the Login screen can't sign anyone in, so the user gets the screen with Retry and Log out.
  nonisolated static func stateWithoutTidexSession(hasClerkSession: Bool) -> AppState {
    hasClerkSession ? .sessionUnavailable : .unauthenticated
  }

  nonisolated static func recoverableAuthState(
    previousState: AppState, currentUserId: String?, localUserId: String?, hasSession: Bool
  ) -> AppState {
    guard hasSession else { return .unauthenticated }
    guard let localUserId else { return .sessionUnavailable }
    if previousState == .termsRequired, currentUserId == nil || currentUserId == localUserId {
      return .termsRequired
    }
    return currentUserId == localUserId ? .authenticated : .sessionUnavailable
  }

  /// Load onboarding completion state from the user row
  /// Called before setting appState to .authenticated to prevent PostAuthOnboarding flash
  private func loadOnboardingStateFromUser(_ user: AuthUser) {
    let finishedRemotely = user.finishedOnboarding
    // Onboarding finished offline is recorded locally until the update reaches the server.
    self.hasFinishedOnboardingRemotely =
      finishedRemotely || OnboardingCompletionStore.isCompletedLocally(userId: user.normalizedId)
  }

  // MARK: - User Profile

  /// Update user profile data (display name and avatar)
  /// Also triggers initial sync in background
  private func updateUserProfile(startInitialSync: Bool = true) async {
    let checkedSessionId = Clerk.shared.session?.id
    do {
      let session = try await sessionForProfileLoad()
      let user = session.user
      guard !Task.isCancelled, appState == .authenticated,
        AuthSessionManager.shared.localSession()?.clerkSessionId == session.clerkSessionId
      else { return }

      let currentUserId = user.normalizedId
      let needsInitialSync = startInitialSync || userId != currentUserId
      applyUserProfile(user)
      if needsInitialSync {
        triggerInitialSync(userId: currentUserId)
        startAuthenticatedUserServices(userId: currentUserId)
      }
    } catch {
      guard !Task.isCancelled else { return }
      if let checkedSessionId, Clerk.shared.session?.id == checkedSessionId,
        AuthSessionManager.shared.isDefinitiveSessionResolutionError(error)
      {
        // A server rejection overrides cached presentation. Keep the local store for
        // this account, including unsynced edits, while removing device credentials.
        let rejectedUserId = userId
        appState = .sessionUnavailable
        await performSignOut(global: false, retainingLocalDataFor: rejectedUserId)
      } else if userDisplayName.isEmpty {
        userDisplayName = "User"
      }
    }
  }

  private func applyUserProfile(_ user: AuthUser) {
    userId = user.normalizedId
    loadOnboardingStateFromUser(user)
    userDisplayName = Self.displayName(for: user)
    applyCachedSettings(userId: user.normalizedId)
  }

  private func startAuthenticatedUserServices(userId: String) {
    runTrackedTask { [weak self] in
      if AuthSessionManager.shared.localSession()?.user.isImpersonating == true {
        await ImpersonationManager.shared.refresh()
      }
      guard !Task.isCancelled, self?.userId == userId else { return }
      await OnboardingCompletionStore.retryPendingMetadataIfNeeded(userId: userId)
      guard !Task.isCancelled, self?.userId == userId else { return }
      await NotificationService.shared.registerIfPermissionAlreadyGranted()
      guard !Task.isCancelled, self?.userId == userId else { return }
      await AppDelegate.shared?.registerCachedAPNsTokenIfNeeded()
    }
  }

  /// The user's name, falling back to the part of the email before the @.
  private static func displayName(for user: AuthUser) -> String {
    if let name = user.name, !name.isEmpty {
      return name
    }
    if let email = user.email {
      return email.components(separatedBy: "@").first ?? email
    }
    return "User"
  }

  /// Applies the avatar, theme and startup tab from the locally stored settings.
  private func applyCachedSettings(userId: String) {
    guard let settings = SettingsRepository.shared.getSettings(for: userId) else { return }
    userAvatarUrl = settings.profile_picture_url
    AppearanceManager.shared.loadFromSettings(settings.theme)
    AppearanceManager.shared.loadCalendarContentColorStyleFromSettings(
      settings.effectiveCalendarContentColorStyle)
    UserDefaults.standard.set(settings.effectiveDefaultStartupTab, forKey: Self.startupTabCacheKey)
  }

  /// Resolves the session for loading the profile. Offline with an expired access token,
  /// the refresh fails, so fall back to the stored session. The user, onboarding state and
  /// cached settings all come from local data, and the sync retries when the network is back.
  private func sessionForProfileLoad() async throws -> AuthSession {
    do {
      // Use AuthSessionManager to prevent concurrent refresh race conditions
      return try await AuthSessionManager.shared.getSession()
    } catch {
      guard AuthSessionManager.shared.isTransientSessionResolutionError(error),
        let stored = AuthSessionManager.shared.localPresentationSession()
      else {
        throw error
      }
      launchLog.warning("[Auth] Session refresh failed transiently; using stored session")
      return stored
    }
  }

  // MARK: - Sync Triggers

  /// Trigger initial sync after authentication
  private func triggerInitialSync(userId: String) {
    SyncStatusManager.shared.resetInitialSync()
    initialSyncNeedsLocalReload = true

    runTrackedTask { [weak self] in
      guard let self else { return }
      let result = await syncInitialData(userId: userId)
      await FriendsMessageOutbox.shared.drain(userId: userId)

      guard self.userId == userId else { return }
      initialSyncNeedsLocalReload =
        result.outcome != .completed
        || SyncCompletionSummary(
          reason: .appLaunch, userId: userId,
          tableResults: result.tableResults, pushResults: result.pushResults
        ).hasLocalReadModelChanges
      applyCachedSettings(userId: userId)
    }
  }

  private func syncInitialData(userId: String) async -> SyncResult {
    await syncCoordinator.loadTrackingState(userId: userId)
    let result = await syncCoordinator.sync(reason: .appLaunch, userId: userId)
    if result.outcome == .alreadyRunning {
      _ = await syncCoordinator.waitForIdle()
    }
    guard self.userId == userId, !Task.isCancelled else {
      return SyncResult(outcome: .cancelled)
    }
    if !initialSyncComplete,
      result.outcome == .alreadyRunning || result.outcome == .skippedRecentSync
    {
      // A targeted sync may have occupied the slot without downloading all account data.
      return await syncCoordinator.sync(reason: .manualRefresh, userId: userId)
    }
    return result
  }

  /// Delay before foreground work starts. iOS 26 and later can post didBecomeActive
  /// while the device locks or the app moves to the background.
  private static let foregroundDebounce: Duration = .milliseconds(300)

  /// Called when app returns to foreground
  /// Triggers a sync with interval guard (won't sync if recent sync occurred)
  func handleAppForeground() {
    if AuthSessionManager.shared.invalidateRemoteIdentity(), appState != .unauthenticated {
      authStateUpdateToken = nil
      appState = .sessionUnavailable
    }
    if appState == .sessionUnavailable {
      runTrackedTask { [weak self] in await self?.checkSession() }
      return
    }
    guard appState == .authenticated else { return }

    foregroundTask?.cancel()
    foregroundTask = Task { [weak self] in
      try? await Task.sleep(for: Self.foregroundDebounce)
      guard !Task.isCancelled, let self, self.appState == .authenticated,
        Self.hasForegroundActiveScene()
      else {
        return
      }
      await refreshAfterForeground()
    }
  }

  /// Called by `ConnectivityMonitor` when the network comes back. Pushes local changes,
  /// bypassing the sync interval guard, and sends queued chat messages.
  func handleConnectivityRestored() async {
    if appState == .sessionUnavailable {
      await checkSession()
      return
    }
    guard appState == .authenticated else { return }
    recheckTermsIfPending()

    // A launch without network can leave userId unset. This also starts the initial sync.
    guard let userId else {
      await updateUserProfile()
      return
    }

    _ = await syncCoordinator.sync(reason: .localChange, userId: userId)
    await FriendsMessageOutbox.shared.drain(userId: userId)
    await OnboardingCompletionStore.retryPendingMetadataIfNeeded(userId: userId)
  }

  /// Called by `ConvexRealtime` when its WebSocket connects again. The server can go away while
  /// the network path stays up, and `ConnectivityMonitor` never sees that, so a failed push would
  /// wait for the next launch or foreground. Retries when the last sync failed or local changes
  /// are still unsent.
  func handleServerReconnected() async {
    guard appState == .authenticated, let userId else { return }
    let lastSyncFailed =
      switch SyncStatusManager.shared.status {
      case .offline, .failed: true
      case .synced, .syncing: false
      }
    if !lastSyncFailed {
      guard await hasPendingChanges(userId: userId) else { return }
    }
    await handleConnectivityRestored()
  }

  /// Cancels pending foreground work. Called when the app resigns active or enters
  /// the background.
  func cancelForegroundWork() {
    foregroundTask?.cancel()
    foregroundTask = nil
  }

  /// Hide an impersonated account before background snapshots or later offline activation.
  @discardableResult
  func handleAppInactive() -> Bool {
    cancelForegroundWork()
    let wasImpersonating = AuthSessionManager.shared.invalidateRemoteIdentity()
    if wasImpersonating { authStateUpdateToken = nil }
    if wasImpersonating, appState == .authenticated || appState == .termsRequired {
      appState = .sessionUnavailable
    }
    return wasImpersonating
  }

  private static func hasForegroundActiveScene() -> Bool {
    UIApplication.shared.connectedScenes.contains { $0.activationState == .foregroundActive }
  }

  private func refreshAfterForeground() async {
    do {
      // Use AuthSessionManager to prevent concurrent refresh race conditions
      let session = try await AuthSessionManager.shared.getSession()
      guard !Task.isCancelled else { return }
      resetLaunchSessionTimeoutCount()
      let userId = session.normalizedUserId

      // If userId already exists, ensure it matches the current session
      if let currentUserId = self.userId, currentUserId != userId {
        return
      }

      recheckTermsIfPending()

      // A launch without network can leave userId unset. This also starts the initial sync.
      if self.userId == nil {
        await updateUserProfile()
        return
      }

      await AppDelegate.shared?.registerCachedAPNsTokenIfNeeded()
      // An impersonation can expire while the app is in the background.
      await ImpersonationManager.shared.refresh()
      guard self.userId == userId else { return }

      await syncCoordinator.loadTrackingState(userId: userId)
      _ = await syncCoordinator.sync(reason: .foreground, userId: userId)
      await FriendsMessageOutbox.shared.drain(userId: userId)
      await OnboardingCompletionStore.retryPendingMetadataIfNeeded(userId: userId)

      if let currentUserIdAfterSync = self.userId, currentUserIdAfterSync != userId {
        return
      }
      await NotificationService.shared.refreshApplicationBadgeCount(viewerUserId: userId)

      // Re-evaluate completed-shift celebration after foreground sync (or sync skip).
      if let currentUserId = self.userId, currentUserId != userId { return }
      ShiftCompletionCelebrationManager.shared.checkForCelebrationFromLocal(userId: userId)
    } catch {
      // Work cancelled by resign-active or background is not a session failure.
      guard !Task.isCancelled else { return }

      if AuthSessionManager.shared.isSessionRevokedError(error) {
        launchLog.warning(
          "[Auth] Foreground session fetch detected revoked session; transitioning to unauthenticated"
        )
        AuthDiagnosticsReporter.shared.record(
          .revokedSessionDetected,
          severity: .error,
          userId: userId,
          appState: String(describing: appState),
          error: error,
          metadata: authFailureMetadata(
            error,
            reason: "foreground_revoked_session",
            previousState: appState
          )
        )
        // The refresh token is gone, so unsynced changes can't push. Keep them for the same
        // user's next sign-in. Read this before the local sign-out removes the session.
        let unsyncedUserId = await userIdWithUnsyncedChanges()
        signOutInProgress = .revokedSession
        do {
          try await Clerk.shared.auth.signOut()
        } catch {
          await ClerkSetup.forgetLocalSession()
        }
        // Run outside this task: clearAllCachedData() cancels foregroundTask.
        Task { @MainActor [weak self] in
          guard let self else { return }
          await clearAllCachedData(retainingLocalDataFor: unsyncedUserId)
          applySignedOutState()
        }
        return
      }

      if AuthSessionManager.shared.isTransientNetworkError(error)
        || (error as? AuthSessionManagerError) != nil
      {
        launchLog.warning(
          "[Auth] Foreground session fetch transient failure; keeping authenticated state")
        AuthDiagnosticsReporter.shared.record(
          .foregroundSessionFailed,
          severity: .warning,
          userId: userId,
          appState: String(describing: appState),
          error: error,
          metadata: authFailureMetadata(
            error,
            reason: "foreground_transient_failure",
            previousState: appState
          )
        )
        if self.userId == nil {
          await updateUserProfile()
        }
        return
      }

      launchLog.warning(
        "[Auth] Foreground session fetch failed: \(error.localizedDescription, privacy: .public)")
      AuthDiagnosticsReporter.shared.record(
        .foregroundSessionFailed,
        severity: .warning,
        userId: userId,
        appState: String(describing: appState),
        error: error,
        metadata: authFailureMetadata(
          error,
          reason: "foreground_session_failure",
          previousState: appState
        )
      )
    }
  }

  /// Called when login is successful
  /// The auth state listener will handle the transition
  func handleLoginSuccess() async {
    await checkSignInAndUpdateState()
  }

  /// Called when terms are accepted
  func handleTermsAccepted() {
    isTermsUpdate = false
    // Reset initialSyncComplete BEFORE setting authenticated state
    // This ensures DashboardView shows loading instead of empty state
    SyncStatusManager.shared.resetInitialSync()
    appState = .authenticated
    runTrackedTask { [weak self] in
      await self?.updateUserProfile()
    }
  }

  /// Called when user declines terms (signs out)
  func handleTermsDeclined() async {
    await signOutKeepingUnsyncedChanges()
  }

  /// Sign out the user from this device only (local scope)
  /// Other devices will remain logged in
  func signOut() async {
    await performSignOut(global: false)
  }

  /// Sign out the user from ALL devices (global scope)
  /// This invalidates all refresh tokens across all devices
  func signOutGlobal() async {
    await performSignOut(global: true)
  }

  /// Pushes local changes before a user-initiated sign-out or an impersonation switch.
  /// - Returns: false when changes are still unsynced, so clearing the local store would
  ///   delete them.
  func syncPendingChangesBeforeSignOut() async -> Bool {
    // Before the profile loads (terms) userId is nil, so use the stored session.
    await Self.pushPendingChanges(
      userId: userIdForSignOutCheck(), store: LocalStore.shared.storeActor
    ) { userId in
      _ = await self.syncCoordinator.sync(reason: .manualRefresh, userId: userId)
      await FriendsMessageOutbox.shared.drain(userId: userId)
    }
  }

  /// Runs `push` when `userId` has unsynced changes in `store`.
  /// - Returns: whether the store is safe to clear afterwards. An unknown user never is.
  static func pushPendingChanges(
    userId: String?,
    store: LocalStoreActor,
    push: (String) async -> Void
  ) async -> Bool {
    guard let userId else { return false }
    guard await hasPendingChanges(userId: userId, in: store) else { return true }
    await push(userId)
    return !(await hasPendingChanges(userId: userId, in: store))
  }

  /// Sign out from a screen that can't ask what to do with unsynced changes (terms decline,
  /// password recovery). Tries to push changes first. If some remain, the session
  /// ends but the local store stays for that user. The same user's next sign-in pushes them,
  /// and a different user's sign-in wipes them.
  func signOutKeepingUnsyncedChanges() async {
    guard let userId = userIdForSignOutCheck() else {
      await signOut()
      return
    }
    let canWipe = await syncPendingChangesBeforeSignOut()
    await performSignOut(global: false, retainingLocalDataFor: canWipe ? nil : userId)
  }

  private func userIdForSignOutCheck() -> String? {
    Self.signOutUserId(
      current: userId,
      local: AuthSessionManager.shared.localSession()?.normalizedUserId,
      offlineFallback: { AuthSessionManager.shared.offlineUserIdFallback() }
    )
  }

  nonisolated static func signOutUserId(
    current: String?,
    local: String?,
    offlineFallback: () -> String?
  ) -> String? {
    if let current, !current.isEmpty { return current }
    if let local, !local.isEmpty { return local }
    return offlineFallback()
  }

  private func hasPendingChanges(userId: String) async -> Bool {
    await Self.hasPendingChanges(userId: userId, in: LocalStore.shared.storeActor)
  }

  private static func hasPendingChanges(userId: String, in store: LocalStoreActor) async -> Bool {
    // A failed read counts as pending so it never wipes by mistake.
    (try? await store.hasPendingChanges(userId: userId)) ?? true
  }

  /// The signed-in user's id when they have unsynced changes, otherwise nil.
  private func userIdWithUnsyncedChanges() async -> String? {
    guard let userId = userIdForSignOutCheck() else { return nil }
    return await hasPendingChanges(userId: userId) ? userId : nil
  }

  /// Internal sign out implementation
  /// - Parameter global: If true, signs out from all devices; if false, only this device
  private func performSignOut(global: Bool, retainingLocalDataFor retainedUserId: String? = nil)
    async
  {
    signOutInProgress = .user
    AuthDiagnosticsReporter.shared.record(
      .userInitiatedSignOut,
      severity: .info,
      userId: userId,
      appState: String(describing: appState),
      metadata: ["global": .bool(global)]
    )
    OnboardingCurrencyCarryoverStore.clearPreferredCurrency()

    // Remove the authenticated device association before destroying the session so
    // a signed-out device cannot receive push-to-start Live Activity notifications.
    await LiveActivityPushTokenService.shared.unregisterCurrentDevice()
    // Same for APNs, so the next user of this device doesn't get this user's pushes.
    await AppDelegate.shared?.unregisterCachedAPNsToken()
    if global {
      // A device still on a GoTrue session could trade it for a new Clerk session afterwards.
      // Best-effort. It runs before the cleanup, because the call saves a token to the shared
      // keychain.
      _ = try? await ConvexAPI.app.mutation(
        "users:endLegacySessions", as: ConvexAPI.Ignored.self)
    }

    // Clear all cached data
    await clearAllCachedData(retainingLocalDataFor: retainedUserId)

    do {
      if global {
        try await authService.signOutGlobal()
      } else {
        try await authService.signOut()
      }
    } catch {
      // Offline, Clerk keeps its session and would restore it on the next launch.
      launchLog.warning("[Auth] Clerk sign-out failed: \(error.localizedDescription)")
      await ClerkSetup.forgetLocalSession()
    }

    // Always transition immediately; auth listener can still emit signedOut afterward.
    applySignedOutState()
  }

  /// Clear all cached data without signing out
  /// Used during sign out and when switching user context (impersonation)
  /// - Parameter retainedUserId: When set, the local store and defaults stay because this
  ///   user has unsynced changes. See `discardRetainedLocalDataIfUserChanged`.
  private func clearAllCachedData(retainingLocalDataFor retainedUserId: String? = nil) async {
    // Stop messaging realtime first so in-flight callbacks can't write the previous
    // user's threads back after the local store is reset.
    friendsRealtimeTask?.cancel()
    SyncRevisionWatcher.shared.stop()
    await FriendsMessagingRealtimeCoordinator.shared.stopForAuthenticatedUser()

    // Cancel all tracked background tasks to prevent stale state updates
    cancelAllBackgroundTasks()
    resetPayrollCaches()

    await clearSignedOutDeviceState()

    CalendarSubscriptionStore.shared.resetForUserChange()
    FriendsScheduleTimeZoneStore.shared.resetForUserChange()
    CalendarSubscriptionStore.clearStoredTokensForUserReset()
    ShiftCompletionCelebrationManager.shared.resetForUserChange()
    CelebrationManager.shared.resetForUserChange()

    // Stop the previous user's sync before the wipe. A page it is still applying would save
    // that user's rows into the emptied store. This also clears the interval guard, so the
    // next user's initial sync isn't blocked.
    await syncCoordinator.resetForUserChange()

    // Clear all local data (shifts, settings, sync state, etc.)
    if retainedUserId == nil {
      await LocalStore.shared.resetAllData()
    }

    // Clear image cache
    ImageCache.shared.clearAll()
    NotificationService.shared.setApplicationBadgeCount(0)

    if retainedUserId == nil, let bundleId = Bundle.main.bundleIdentifier {
      // What this device has already been shown stays true for the next account.
      let deviceKeys = [
        "hasCompletedPreAuthOnboarding", ConnectAIPromoCard.dismissedKey,
        ConnectAIAnnouncement.statusKey,
      ]
      let deviceValues = deviceKeys.map { UserDefaults.standard.object(forKey: $0) }
      UserDefaults.standard.removePersistentDomain(forName: bundleId)
      for (key, value) in zip(deviceKeys, deviceValues) where value != nil {
        UserDefaults.standard.set(value, forKey: key)
      }
    }

    retainLocalData(for: retainedUserId)
    SyncStatusManager.shared.resetInitialSync()
  }

  private static let retainedLocalDataUserIdKey = "auth.retained_local_data_user_id"

  /// Records whose data is still in the local store after a sign-out that kept it.
  private func retainLocalData(for userId: String?) {
    guard let userId, !userId.isEmpty else { return }
    UserDefaults.standard.set(userId, forKey: Self.retainedLocalDataUserIdKey)
  }

  nonisolated static func shouldWipeRetainedData(
    retainedUserId: String?,
    sessionUserId: String
  ) -> Bool {
    guard let retainedUserId, !retainedUserId.isEmpty else { return false }
    return retainedUserId.lowercased() != sessionUserId.lowercased()
  }

  /// Runs at sign-in. The local store has no owner field, so a store kept for user A
  /// must not reach user B. Same user keeps it and pushes the changes.
  private func discardRetainedLocalDataIfUserChanged() async {
    let defaults = UserDefaults.standard
    guard let retainedUserId = defaults.string(forKey: Self.retainedLocalDataUserIdKey),
      let sessionUserId = AuthSessionManager.shared.localSession()?.normalizedUserId
    else {
      return
    }
    if Self.shouldWipeRetainedData(retainedUserId: retainedUserId, sessionUserId: sessionUserId) {
      launchLog.warning("[Auth] Different user signed in; wiping retained local data")
      await clearAllCachedData()
    } else {
      defaults.removeObject(forKey: Self.retainedLocalDataUserIdKey)
    }
  }

  /// Device-local cleanup that needs no session: widgets, the extension keychain token,
  /// and Live Activities. Also runs when the SDK signs the user out on its own.
  private func clearSignedOutDeviceState() async {
    // Invalidate any queued widget refreshes before clearing shared state so
    // background tasks cannot repopulate App Group data after sign-out.
    await NativeWidgetStorage.invalidatePendingRefreshes()

    await AppDelegate.shared?.endAllLiveActivities(reason: "auth/session context reset")

    NativeWidgetStorage.clearWidgetStorage()
    NativeWidgetStorage.clearFriendWidgetStorage()
    PendingInviteStore.clear()

    // Clear the access token shared with iPhone extensions, and the cached user.
    AuthSessionManager.shared.clearSharedKeychain()
    AuthSessionManager.shared.clearCachedUser()
    WidgetAppGroup.markSignedOut()
    // A sign-out that keeps unsynced data keeps UserDefaults, so clear the demo shift here.
    OnboardingFirstShiftCarryoverStore.clear()
    // A GoTrue session still in the keychain would sign this account in at the next launch.
    LegacySessionExchange.discardLeftoverSession()

    // After the cached user is gone, so a refresh still in flight can't index again.
    await AssistantSpotlight.removeAll()
  }

  private func resetPayrollCaches() {
    StatsService.shared.clearCache()
    MonthlyPayrollReadService.shared.invalidateSharedCache()
  }

  private func applySignedOutState() {
    resetLaunchSessionTimeoutCount()
    signOutInProgress = nil
    appState = .unauthenticated
    pendingDeepLink = nil
    userId = nil
    userDisplayName = ""
    userAvatarUrl = nil
    hasFinishedOnboardingRemotely = false
    SyncStatusManager.shared.resetInitialSync()
    NotificationService.shared.setApplicationBadgeCount(0)
    NotificationService.shared.clearDeliveredNotifications()
  }

  /// Force a session check (useful for debugging or manual refresh)
  func checkSession() async {
    guard authStateUpdateToken == nil else { return }
    let token = UUID()
    authStateUpdateToken = token
    defer { if authStateUpdateToken == token { authStateUpdateToken = nil } }
    let previousState = appState
    appState = .loading

    do {
      let session = try await authService.getSession()
      guard authStateUpdateToken == token else { return }
      if session != nil {
        resetLaunchSessionTimeoutCount()
        await checkTermsAndUpdateState()
      } else {
        appState = .unauthenticated
      }
    } catch {
      guard authStateUpdateToken == token else { return }
      if isLaunchSessionTimeoutError(error) {
        if handleRepeatedLaunchSessionTimeoutIfNeeded(previousState: previousState) {
          return
        }
        launchLog.warning("[Launch] checkSession timed out; applying non-destructive fallback")
        applyRecoverableAuthFailureFallback(previousState: previousState)
        return
      }

      // Avoid false logout loops when startup auth hits transient network/session timeouts.
      if AuthSessionManager.shared.isTransientNetworkError(error)
        || (error as? AuthSessionManagerError) != nil
      {
        launchLog.warning(
          "[Launch] checkSession transient failure; applying non-destructive fallback")
        AuthDiagnosticsReporter.shared.record(
          .recoverableAuthFailure,
          severity: .warning,
          userId: userId,
          appState: String(describing: previousState),
          error: error,
          metadata: authFailureMetadata(
            error,
            reason: "manual_check_recoverable_failure",
            previousState: previousState
          )
        )
        applyRecoverableAuthFailureFallback(previousState: previousState)
        return
      }
      AuthDiagnosticsReporter.shared.record(
        .forcedUnauthenticated,
        severity: .warning,
        userId: userId,
        appState: String(describing: previousState),
        error: error,
        metadata: authFailureMetadata(
          error,
          reason: "manual_check_forced_unauthenticated",
          previousState: previousState
        )
      )
      appState = Self.stateWithoutTidexSession(hasClerkSession: Clerk.shared.session != nil)
    }
  }

  private func recordAuthStateEvent(_ event: String, hasSession: Bool) {
    AuthDiagnosticsReporter.shared.record(
      event == "initial_session" && hasSession ? .initialSessionReceived : .authStateChanged,
      severity: .debug,
      userId: userId,
      appState: String(describing: appState),
      authEvent: event,
      metadata: ["has_session": .bool(hasSession)]
    )
  }

  private func currentLaunchSessionTimeoutCount() -> Int {
    UserDefaults.standard.integer(forKey: Self.launchSessionTimeoutCountKey)
  }

  private func authFailureMetadata(
    _ error: Error,
    reason: String,
    previousState: AppState
  ) -> [String: AnyJSON] {
    [
      "reason": .string(reason),
      "previous_app_state": .string(String(describing: previousState)),
      "current_app_state": .string(String(describing: appState)),
      "did_receive_initial_session": .bool(didReceiveInitialSession),
      "is_updating_auth_state": .bool(authStateUpdateToken != nil),
      "launch_session_timeout_count": .integer(currentLaunchSessionTimeoutCount()),
      "is_revoked_error": .bool(AuthSessionManager.shared.isSessionRevokedError(error)),
      "is_transient_network_error": .bool(AuthSessionManager.shared.isTransientNetworkError(error)),
      "is_transient_session_resolution_error": .bool(
        AuthSessionManager.shared.isTransientSessionResolutionError(error)
      ),
    ]
  }

  // MARK: - Profile Updates

  /// Update the user's display name
  /// Called from ProfileSettingsViewModel after successfully saving the name
  func updateDisplayName(_ name: String) {
    userDisplayName = name
  }

  /// Update the user's avatar URL
  /// Called from ProfileSettingsViewModel after uploading/removing the avatar
  func updateAvatarUrl(_ url: String?) {
    userAvatarUrl = url
  }

  // MARK: - Deep Link Handling

  /// Handle a deep link URL and set pendingDeepLink for navigation
  /// Called from AppLifecycleHandler when the app receives a tidex:// URL
  ///
  /// Supported URL formats:
  /// - tidex://sharing?user=<userId> → Navigate to sharing tab and select the sharer
  /// - tidex://sharing/manage?highlight=<userId> → Open that friend's profile, or the add friend sheet
  /// - tidex://shifts?dates=2025-01-15,2025-01-16 → Navigate to shifts with dates selected
  /// - tidex://shifts?shiftIds=<uuid>&dates=2025-01-15&action=highlight → Highlight/open specific shifts
  /// - tidex://settings/pay?jobId=<uuid> → Open pay settings
  /// - tidex://admin?tab=reports&reportId=<uuid> → Open admin reports
  /// - tidex://invite/<userId> or https://tidex.no/invite/<userId> → Ask to share with that user
  func handleDeepLink(_ url: URL) {
    guard let deepLink = AppDeepLinkResolver.resolve(url) else { return }
    if case .invite(let inviterId) = deepLink {
      // Kept until the main app shows it, through sign-up and onboarding if need be.
      PendingInviteStore.save(
        inviterId: inviterId, openedBy: appState == .authenticated ? userId : nil)
    }
    pendingDeepLink = deepLink
  }

  /// Clear the pending deep link after it has been consumed
  func clearPendingDeepLink() {
    pendingDeepLink = nil
  }

  // MARK: - Impersonation Support

  /// Prepare for user context switch (before an impersonation starts or ends)
  /// Clears all cached data without signing out, unsynced changes included. Call
  /// `syncPendingChangesBeforeSignOut()` first while the server still acts as the current user.
  /// Called by ImpersonationManager before it changes the impersonation on the server
  func prepareForUserSwitch() async {
    await clearAllCachedData()
  }

  /// Complete user context switch (after the server switched the user)
  /// Reloads user profile and waits for sync to complete
  /// Called by ImpersonationManager after it changed the impersonation on the server
  func completeUserSwitch() async {
    do {
      AuthSessionManager.shared.clearCachedUser()
      let session = try await sessionForProfileLoad()
      let user = session.user
      let currentUserId = user.normalizedId

      // Store user ID
      self.userId = currentUserId

      loadOnboardingStateFromUser(user)
      userDisplayName = Self.displayName(for: user)

      // Register only if permission already exists. Do not prompt during account switching.
      await NotificationService.shared.registerIfPermissionAlreadyGranted()
      applyCachedSettings(userId: currentUserId)

      // Skip during impersonation to prevent registering the admin's device
      // token under the impersonated user's account
      if !ImpersonationManager.shared.isImpersonating {
        await AppDelegate.shared?.registerCachedAPNsTokenIfNeeded()
      }

      // Run sync and WAIT for it to complete (unlike normal flow which runs in background)
      SyncStatusManager.shared.resetInitialSync()
      _ = await syncInitialData(userId: currentUserId)
      applyCachedSettings(userId: currentUserId)
    } catch {
      userDisplayName = "User"
    }
  }
}

#if DEBUG
  extension AppCoordinator {
    func configureForUITesting(
      userId: String,
      displayName: String,
      avatarUrl: String? = nil
    ) {
      self.userId = userId
      self.userDisplayName = displayName
      self.userAvatarUrl = avatarUrl
      self.hasFinishedOnboardingRemotely = true
      SyncStatusManager.shared.recordSyncResult(
        SyncResult(outcome: .completed), reason: .appLaunch,
        userId: userId, tables: SyncTable.allCases,
        generation: SyncStatusManager.shared.initialSyncGeneration)
      self.appState = .authenticated
      self.pendingDeepLink = nil
    }
  }
#endif
