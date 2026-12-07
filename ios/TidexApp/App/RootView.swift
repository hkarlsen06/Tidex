import SwiftData
import SwiftUI
import UIKit
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable anonymous_argument_in_multiline_closure closure_body_length
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable conditional_returns_on_newline explicit_acl explicit_top_level_acl explicit_type_interface
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable file_length file_types_order function_parameter_count multiline_arguments_brackets no_empty_block
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable no_magic_numbers prefer_asset_symbols
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable prefixed_toplevel_constant required_deinit type_body_length type_contents_order
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable type_name
import os

private let launchLog = Logger(subsystem: "no.tidex.app", category: "Launch")

extension Notification.Name {
  static let restartPreAuthOnboarding = Notification.Name("restartPreAuthOnboarding")
}

/// Starts with cached appearance state before constructing the main content.
/// SwiftUI lifecycle callbacks do not establish when a frame reaches the display.
struct RootView: View {
  @State private var isReady = false

  #if DEBUG
    private let uiTestingConfiguration = UITestingConfiguration.current
  #endif

  var body: some View {
    #if DEBUG
      if let uiTestingConfiguration {
        UITestingRootView(configuration: uiTestingConfiguration)
      } else {
        launchContent
      }
    #else
      launchContent
    #endif
  }

  @ViewBuilder private var launchContent: some View {
    if isReady {
      if LocalStore.shared.isStorageUnavailable {
        ZStack {
          TidexAppBackground()
          ContentUnavailableView {
            Label(
              String(localized: .alertsStorageIssueTitle),
              systemImage: "externaldrive.badge.exclamationmark"
            )
          } description: {
            Text(.storageUnavailableMessage)
          }
          .foregroundStyle(Color.tidexTextPrimary)
        }
      } else {
        RootContent()
      }
    } else {
      LoadingView()
        .task {
          // Defer main content construction to the loading view task.
          isReady = true
        }
    }
  }
}

/// Actual root content that manages the app's navigation based on authentication state.
/// Handles transitions between: Loading -> Onboarding -> Login -> MFA -> Post-Auth Onboarding -> Dashboard
private struct RootContent: View {
  private let coordinator = AppCoordinator.shared
  private let appGate = AppGate.shared
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  // Theme is handled at UIKit window level - no need to observe AppearanceManager here

  // Onboarding state - explicit naming for two-phase onboarding
  @AppStorage("hasCompletedPreAuthOnboarding") private var hasCompletedPreAuthOnboarding = false
  @AppStorage("hasCompletedPostAuthOnboarding") private var hasCompletedPostAuthOnboarding = false

  // Navigation state for transitioning from onboarding to auth
  @State private var showAuthAfterOnboarding = false
  @State private var authDestination: AuthDestination = .login
  /// The shift saved in the pre-auth demo, shown on the sign-up screen.
  @State private var demoShift: PreAuthDemoShift?

  @State private var activeChatToast: InAppChatToastPayload?
  @State private var chatToastDismissTask: Task<Void, Never>?

  enum AuthDestination {
    case login
    case signup
  }

  var body: some View {
    ZStack {
      TidexAppBackground()

      // Content based on app state
      Group {
        if let block = appGate.block {
          AppGateView(block: block) {
            await appGate.refresh()
          }
          .transition(.opacity)
        } else {
          switch coordinator.appState {
          case .loading:
            LoadingView()

          case .sessionUnavailable:
            ContentUnavailableView {
              Label(
                String(localized: .authErrorSessionTimedOut),
                systemImage: "person.crop.circle.badge.exclamationmark"
              )
            } actions: {
              Button(String(localized: .commonRetry)) {
                Task { await coordinator.checkSession() }
              }
              .buttonStyle(.borderedProminent)
              .tint(.tidexBlue)
            }

          case .unauthenticated:
            if !hasCompletedPreAuthOnboarding, !showAuthAfterOnboarding {
              // The welcome page and the Add screen demo.
              OnboardingView(
                onNavigateToSignup: { shift in
                  demoShift = shift
                  completePreAuthOnboarding(destination: .signup)
                },
                onNavigateToLogin: {
                  completePreAuthOnboarding(destination: .login)
                }
              )
              .transition(.opacity)
            } else {
              // Show auth navigation with the selected destination
              AuthNavigationView(
                initialScreen: authDestination == .signup ? .signup : .login,
                demoShift: demoShift
              )
              .transition(.opacity)
            }

          case .termsRequired:
            if SignupTermsGate.shared.isSigningUp {
              // Sign-up is saving the terms the person just accepted. See SignupTermsGate.
              LoadingView()
            } else {
              AcceptTermsView(isUpdate: coordinator.isTermsUpdate, coordinator: coordinator)
                .transition(.opacity)
            }

          case .authenticated:
            if !hasCompletedPostAuthOnboarding, !coordinator.hasFinishedOnboardingRemotely {
              PostAuthOnboardingView(
                onComplete: {
                  hasCompletedPostAuthOnboarding = true
                },
                userId: coordinator.userId ?? ""
              )
              .transition(.opacity)
            } else {
              MainTabView()
                .modifier(ConnectAIAnnouncementPresenter())
                .overlay(alignment: .top) {
                  if let activeChatToast {
                    InAppChatToastView(
                      payload: activeChatToast,
                      onTap: {
                        dismissChatToast()
                        guard activeChatToast.destination == .friendChat,
                          !activeChatToast.threadId.isEmpty
                        else {
                          return
                        }

                        coordinator.pendingDeepLink = .friendChat(
                          threadId: activeChatToast.threadId,
                          messageId: activeChatToast.messageId,
                          senderUserId: activeChatToast.senderUserId,
                          typingUserId: activeChatToast.typingUserId,
                          navigationRequestId: UUID()
                        )
                      },
                      onDismiss: {
                        dismissChatToast()
                      }
                    )
                    .frame(maxWidth: AdaptiveMaxWidth.tabContent)
                    .contentMargins(for: .container, edges: .horizontal)
                    .padding(.top, 8)
                    .transition(
                      reduceMotion ? .opacity : .move(edge: .top).combined(with: .opacity)
                    )
                    .zIndex(10)
                  }
                }
            }
          }
        }
      }
    }
    .motionAnimation(
      .pageTransition, value: hasCompletedPreAuthOnboarding, reduceMotion: reduceMotion
    )
    .motionAnimation(
      .pageTransition, value: hasCompletedPostAuthOnboarding, reduceMotion: reduceMotion
    )
    .environment(coordinator)
    // Theme is handled at UIKit window level via AppearanceManager.applyToWindows()
    // Don't use .preferredColorScheme() here as it conflicts with window.overrideUserInterfaceStyle
    .onAppear {
      launchLog.info(
        "[Launch] RootContent.onAppear – appState=\(String(describing: coordinator.appState))")
    }
    .task {
      // Also poll, so an app left open sees maintenance within a minute.
      while !Task.isCancelled {
        await appGate.refresh()
        try? await Task.sleep(for: .seconds(60))
      }
    }
    .onReceive(NotificationCenter.default.publisher(for: .restartPreAuthOnboarding)) { _ in
      restartPreAuthOnboarding()
    }
    .onReceive(NotificationCenter.default.publisher(for: .inAppChatToastRequested)) {
      notification in
      guard coordinator.appState == .authenticated,
        let payload = notification.object as? InAppChatToastPayload
      else {
        return
      }

      showChatToast(payload)
    }
    .onDisappear {
      chatToastDismissTask?.cancel()
      chatToastDismissTask = nil
    }
  }

  private func showChatToast(_ payload: InAppChatToastPayload) {
    chatToastDismissTask?.cancel()
    withAnimation(reduceMotion ? .easeOut(duration: 0.2) : .spring(duration: 0.32, bounce: 0.14)) {
      activeChatToast = payload
    }

    chatToastDismissTask = Task { @MainActor in
      // Give VoiceOver and Switch Control users more time to reach the toast.
      let assistiveTechnologyRunning =
        UIAccessibility.isVoiceOverRunning || UIAccessibility.isSwitchControlRunning
      try? await Task.sleep(for: .seconds(assistiveTechnologyRunning ? 20 : 6))
      guard !Task.isCancelled else { return }
      dismissChatToast()
    }
  }

  private func dismissChatToast() {
    chatToastDismissTask?.cancel()
    chatToastDismissTask = nil
    withAnimation(reduceMotion ? .easeOut(duration: 0.2) : .spring(duration: 0.28, bounce: 0.08)) {
      activeChatToast = nil
    }
  }

  private func completePreAuthOnboarding(destination: AuthDestination) {
    performWithoutRootTransition {
      hasCompletedPreAuthOnboarding = true
      authDestination = destination
      showAuthAfterOnboarding = true
    }
  }

  private func restartPreAuthOnboarding() {
    performWithoutRootTransition {
      hasCompletedPreAuthOnboarding = false
      showAuthAfterOnboarding = false
      authDestination = .login
    }
  }

  private func performWithoutRootTransition(_ updates: () -> Void) {
    var transaction = Transaction(animation: nil)
    transaction.disablesAnimations = true
    withTransaction(transaction, updates)
  }
}

// MARK: - Loading View

/// Initial loading view shown while checking authentication state
/// Matches the splash screen exactly, with a spinner below the logo
struct LoadingView: View {
  private let appearanceManager = AppearanceManager.shared
  @Environment(\.colorScheme) private var systemColorScheme

  private var launchBackgroundColor: Color {
    let userInterfaceStyle: UIUserInterfaceStyle

    switch appearanceManager.theme.resolvedColorScheme(fallback: systemColorScheme) {
    case .light:
      userInterfaceStyle = .light

    case .dark:
      userInterfaceStyle = .dark

    @unknown default:
      userInterfaceStyle = .light
    }

    let traits = UITraitCollection(userInterfaceStyle: userInterfaceStyle)
    if let color = UIColor(named: "LaunchBackground", in: .main, compatibleWith: traits) {
      return Color(uiColor: color)
    }

    return .tidexLaunchBackground
  }

  var body: some View {
    ZStack {
      // Use the cached app theme so the first SwiftUI frame matches the
      // user's last-selected appearance as early as possible.
      launchBackgroundColor

      // Center the logo without reading container geometry during launch.
      Image("TidexLaunchLogo")
        .resizable()
        .scaledToFit()
        .frame(width: 150, height: 150)
        .accessibilityHidden(true)

      ProgressView()
        .progressViewStyle(CircularProgressViewStyle(tint: .tidexBlue))
        .scaleEffect(1.2)
        .offset(y: 105)
        .accessibilityLabel(Text(.commonLoading))
    }
    .ignoresSafeArea()
    .onAppear {
      launchLog.info("[Launch] LoadingView.onAppear – view appeared")
    }
  }
}

#Preview("Root View") {
  RootView()
}

#Preview("Loading View") {
  ZStack {
    TidexAppBackground()
    LoadingView()
  }
}

#if DEBUG
  private struct UITestingConfiguration {
    enum Scenario: String {
      case designReview = "design-review"
      case appStoreScreenshots = "app-store-screenshots"
      case friendsChat = "friends-chat"
      case friendsChatReply = "friends-chat-reply"
      case friendsChatLongHistory = "friends-chat-long-history"
    }

    let scenario: Scenario

    static var current: Self? {
      let processInfo = ProcessInfo.processInfo
      guard processInfo.arguments.contains("-ui-testing") else { return nil }

      let rawScenario =
        processInfo.environment["TIDEX_UI_TEST_SCENARIO"] ?? Scenario.friendsChat.rawValue
      let scenario = Scenario(rawValue: rawScenario) ?? .friendsChat
      return Self(scenario: scenario)
    }
  }

  private struct UITestingRootView: View {
    let configuration: UITestingConfiguration

    var body: some View {
      switch configuration.scenario {
      case .designReview:
        DesignReviewView()

      case .appStoreScreenshots:
        AppStoreScreenshotView()

      case .friendsChat, .friendsChatReply, .friendsChatLongHistory:
        FriendsThreadUITestHostView(configuration: configuration)
      }
    }
  }

  private struct FriendsThreadUITestHostView: View {
    let configuration: UITestingConfiguration

    @State private var viewModel: FriendsThreadViewModel?
    @State private var errorMessage: String?

    var body: some View {
      Group {
        if let viewModel {
          NavigationStack {
            FriendsThreadView(viewModel: viewModel)
          }
        } else if let errorMessage {
          Text(errorMessage)
            .accessibilityIdentifier("ui-testing.error")
        } else {
          ProgressView()
            .accessibilityIdentifier("ui-testing.loading")
        }
      }
      .task {
        guard viewModel == nil, errorMessage == nil else { return }

        do {
          viewModel = try await makeViewModel(for: configuration.scenario)
        } catch {
          errorMessage = ErrorTranslations.translate(error)
        }
      }
    }

    private func makeViewModel(
      for scenario: UITestingConfiguration.Scenario
    ) async throws -> FriendsThreadViewModel {
      let storage = try FriendsThreadUITestStorage.make()
      let thread = FriendsThreadUITestFixtures.thread
      let isLongHistory = scenario == .friendsChatLongHistory
      let messages =
        isLongHistory
        ? FriendsThreadUITestFixtures.longHistory : FriendsThreadUITestFixtures.messages
      let service = FriendsThreadUITestService(
        threadSummary: thread,
        messages: messages,
        olderPageDelay: isLongHistory ? .milliseconds(600) : .zero
      )

      await storage.repository.saveThread(thread, for: FriendsThreadUITestFixtures.viewerUserId)
      await storage.repository.saveMessages(
        Array(messages.suffix(FriendsThreadUITestService.pageSize)),
        in: thread.id,
        for: FriendsThreadUITestFixtures.viewerUserId
      )

      AppCoordinator.shared.configureForUITesting(
        userId: FriendsThreadUITestFixtures.viewerUserId,
        displayName: FriendsThreadUITestFixtures.viewerDisplayName
      )

      let viewModel = FriendsThreadViewModel(
        route: FriendsThreadUITestFixtures.route,
        viewerUserId: FriendsThreadUITestFixtures.viewerUserId,
        service: service,
        capabilities: FriendsThreadUITestCapabilities(),
        shareVisibilityResolver: FriendsThreadUITestShareVisibilityResolver(),
        sharingPreviewService: FriendsThreadUITestSharingPreviewService(),
        sharedShiftsCache: FriendsThreadUITestSharedShiftsCache(),
        repository: storage.repository,
        composerDraftStore: storage.draftStore,
        realtimeCoordinator: FriendsThreadUITestRealtimeCoordinator()
      )

      if scenario == .friendsChatReply,
        let replyTarget = FriendsThreadUITestFixtures.messages.first
      {
        viewModel.setReplyTarget(replyTarget)
      }

      return viewModel
    }
  }

  private enum FriendsThreadUITestFixtures {
    static let viewerUserId = "ui-test-viewer"
    static let viewerDisplayName = "UITest Viewer"
    static let counterpartUserId = "ui-test-friend"

    static let thread = FriendThread(
      id: "ui-test-thread",
      kind: .direct,
      title: nil,
      avatarUrl: nil,
      metadataData: nil,
      counterpartUserId: counterpartUserId,
      counterpartDisplayName: "UITest Friend",
      counterpartProfilePictureUrl: nil,
      counterpartOAuthAvatarUrl: nil,
      lastMessageId: "ui-test-outgoing-1",
      lastMessageSenderId: viewerUserId,
      lastMessageAt: Date(timeIntervalSince1970: 1_762_000_120),
      lastMessageBody: "Earlier outgoing message",
      lastMessageHasImage: false,
      unreadCount: 1,
      muted: false,
      createdAt: Date(timeIntervalSince1970: 1_762_000_000)
    )

    static let route = FriendChatRoute(
      thread: thread,
      fallbackDisplayName: "UITest Friend",
      fallbackAvatarUrl: nil
    )

    static let messages: [FriendMessage] = [
      FriendMessage(
        id: "ui-test-incoming-1",
        threadId: thread.id,
        senderUserId: counterpartUserId,
        messageType: .user,
        body: "Initial incoming message",
        clientId: "",
        replyToMessageId: nil,
        createdAt: Date(timeIntervalSince1970: 1_762_000_060),
        editedAt: nil,
        deletedAt: nil,
        metadataData: nil,
        attachments: [],
        reactions: [],
        sendState: .sent,
        failureMessage: nil
      ),
      FriendMessage(
        id: "ui-test-outgoing-1",
        threadId: thread.id,
        senderUserId: viewerUserId,
        messageType: .user,
        body: "Earlier outgoing message",
        clientId: "ui-test-outgoing-client-1",
        replyToMessageId: nil,
        createdAt: Date(timeIntervalSince1970: 1_762_000_120),
        editedAt: nil,
        deletedAt: nil,
        metadataData: nil,
        attachments: [],
        reactions: [],
        sendState: .sent,
        failureMessage: nil
      ),
    ]

    /// 300 messages, so a fast fling reaches the top while older pages are still arriving.
    static let longHistory: [FriendMessage] = (0..<300).map { index in
      let isOutgoing = index % 3 == 0
      let lineCount = index % 4 + 1
      return FriendMessage(
        id: "ui-test-history-\(index)",
        threadId: thread.id,
        senderUserId: isOutgoing ? viewerUserId : counterpartUserId,
        messageType: .user,
        body: (1...lineCount).map { "Message \(index), line \($0)" }.joined(separator: "\n"),
        clientId: isOutgoing ? "ui-test-history-client-\(index)" : "",
        replyToMessageId: index > 0 && index % 17 == 0 ? "ui-test-history-\(index - 5)" : nil,
        createdAt: Date(timeIntervalSince1970: 1_761_000_000 + Double(index) * 600),
        editedAt: nil,
        deletedAt: nil,
        metadataData: nil,
        attachments: [],
        reactions: [],
        sendState: .sent,
        failureMessage: nil
      )
    }
  }

  private struct FriendsThreadUITestStorage {
    let repository: FriendsMessagesRepository
    let draftStore: FriendsComposerDraftStore

    @MainActor
    static func make() throws -> Self {
      let schema = Schema([
        LocalPendingFriendComposerDraft.self,
        LocalThread.self,
        LocalThreadState.self,
        LocalMessage.self,
        LocalMessageAttachment.self,
        LocalMessageReaction.self,
      ])

      let configuration = ModelConfiguration(
        schema: schema,
        isStoredInMemoryOnly: true,
        allowsSave: true
      )

      let container = try ModelContainer(for: schema, configurations: [configuration])
      let storeActor = LocalStoreActor(modelContainer: container)

      return Self(
        repository: FriendsMessagesRepository(container: container, storeActor: storeActor),
        draftStore: FriendsComposerDraftStore(container: container, storeActor: storeActor)
      )
    }
  }

  private struct FriendsThreadUITestCapabilities: FriendsMessagingCapabilityProviding {
    let canSendShiftSnapshots = false
  }

  @MainActor
  private final class FriendsThreadUITestShareVisibilityResolver:
    FriendsThreadShareVisibilityResolving
  {
    func canCounterpartSeeOwnerEarnings(counterpartUserId _: String) async -> Bool {
      await Task.yield()
      return false
    }

    func invalidateCachedVisibility(counterpartUserId _: String?) {}
  }

  @MainActor
  private final class FriendsThreadUITestSharingPreviewService: SharingPreviewProviding {
    func fetchShiftPreviews(sharerIds _: [String], forceRefresh _: Bool) async
      -> [SharerShiftPreview]
    {
      await Task.yield()
      return []
    }
  }

  @MainActor
  private final class FriendsThreadUITestSharedShiftsCache: SharedShiftsCaching {
    func getCachedFriends(
      for _: String,
      includeHidden _: Bool
    ) -> SharedShiftsRepository.CachedFriendsSnapshot {
      .init(sharers: [], chatOnlyUserIds: [])
    }

    func getShiftPreviews(for _: String) -> [String: SharerShiftPreview] {
      [:]
    }

    func saveShiftPreviews(_: [SharerShiftPreview], for _: String) async {
      await Task.yield()
    }
  }

  @MainActor
  private final class FriendsThreadUITestRealtimeCoordinator: FriendsMessagingRealtimeCoordinating {
    func startForAuthenticatedUser(viewerUserId _: String) async { await Task.yield() }
    func stopForAuthenticatedUser() async { await Task.yield() }
    func handleAppDidBecomeActive() async { await Task.yield() }
    func setFriendsFeedVisible(_: Bool) {}
    func setVisibleThreadIds(_: [String]) {}
    func setActiveThread(threadId _: String, viewerUserId _: String) async { await Task.yield() }
    func clearActiveThread(threadId _: String) async { await Task.yield() }
    func startThreadListSubscription(viewerUserId _: String) async { await Task.yield() }
    func stopThreadListSubscription() async { await Task.yield() }
    func startThreadSubscription(threadId _: String, viewerUserId _: String) async {
      await Task.yield()
    }
    func stopThreadSubscription(threadId _: String) async { await Task.yield() }
    func sendTypingStart(threadId _: String, userId _: String) async -> Bool {
      await Task.yield()
      return true
    }
    func sendTypingStop(threadId _: String, userId _: String) async -> Bool {
      await Task.yield()
      return true
    }
  }

  @MainActor
  private final class FriendsThreadUITestService: FriendsMessagingServiceProviding {
    static let pageSize = 50

    private var threadSummary: FriendThread
    private var messages: [FriendMessage]
    private let olderPageDelay: Duration
    private var sentMessageCount = 0

    init(threadSummary: FriendThread, messages: [FriendMessage], olderPageDelay: Duration) {
      self.threadSummary = threadSummary
      self.messages = messages
      self.olderPageDelay = olderPageDelay
    }

    private func page(before cursor: FriendMessageCursor?, limit: Int) -> FriendThreadMessagesPage {
      let end =
        cursor.flatMap { cursor in messages.firstIndex { $0.id == cursor.messageId } }
        ?? messages.endIndex
      let start = max(messages.startIndex, end - limit)
      return FriendThreadMessagesPage(
        messages: Array(messages[start..<end]),
        nextCursor: start > 0
          ? FriendMessageCursor(createdAt: messages[start].createdAt, messageId: messages[start].id)
          : nil,
        hasMore: start > 0
      )
    }

    func getOrCreateDirectThread(otherUserId _: String) async -> FriendThread {
      await Task.yield()
      return threadSummary
    }

    func listMyThreads(limit _: Int, before _: FriendThreadCursor?) async -> [FriendThread] {
      await Task.yield()
      return [threadSummary]
    }

    func fetchInboxSyncSnapshotV2(limit _: Int, before _: FriendThreadCursor?) async
      -> FriendInboxSyncSnapshot
    {
      await Task.yield()
      return FriendInboxSyncSnapshot(
        threads: [threadSummary],
        unreadDirectMessageCount: 0,
        nextCursor: nil,
        snapshotVersion: 0,
        retainedFromVersion: 0,
        hasMore: false
      )
    }

    func listInboxEventsV2(afterVersion _: Int64, limit _: Int) async
      -> FriendInboxSyncEventsPage
    {
      await Task.yield()
      return FriendInboxSyncEventsPage(
        requiresSnapshot: false,
        latestVersion: 0,
        retainedFromVersion: 0,
        hasMore: false,
        events: []
      )
    }

    func listThreadMessages(
      threadId _: String,
      limit _: Int,
      before _: FriendMessageCursor?
    ) async -> [FriendMessage] {
      await Task.yield()
      return messages
    }

    func listThreadMessagesV2(
      threadId _: String,
      limit: Int,
      before cursor: FriendMessageCursor?
    ) async -> FriendThreadMessagesPage {
      if cursor != nil, olderPageDelay > .zero {
        try? await Task.sleep(for: olderPageDelay)
      } else {
        await Task.yield()
      }
      return page(before: cursor, limit: limit)
    }

    func fetchThreadSyncSnapshotV2(threadId _: String, messageLimit: Int) async
      -> FriendThreadSyncSnapshot
    {
      await Task.yield()
      let newestPage = page(before: nil, limit: messageLimit)
      let viewerState = FriendThreadState(
        threadId: threadSummary.id,
        userId: FriendsThreadUITestFixtures.viewerUserId,
        lastReadMessageId: messages.last?.id,
        lastReadAt: messages.last?.createdAt,
        muted: threadSummary.muted,
        updatedAt: Date()
      )

      return FriendThreadSyncSnapshot(
        thread: threadSummary,
        viewerState: viewerState,
        counterpartPresence: threadSummary.counterpartUserId.map {
          FriendThreadCounterpartPresence(
            userId: $0,
            displayName: threadSummary.counterpartDisplayName,
            profilePictureUrl: threadSummary.counterpartProfilePictureUrl,
            oauthAvatarUrl: threadSummary.counterpartOAuthAvatarUrl
          )
        },
        messages: newestPage.messages,
        nextCursor: newestPage.nextCursor,
        snapshotVersion: 0,
        retainedFromVersion: 0,
        hasMore: newestPage.hasMore
      )
    }

    func listThreadEventsV2(threadId _: String, afterVersion _: Int64, limit _: Int) async
      -> FriendThreadSyncEventsPage
    {
      await Task.yield()
      return FriendThreadSyncEventsPage(
        requiresSnapshot: false,
        latestVersion: 0,
        retainedFromVersion: 0,
        hasMore: false,
        events: []
      )
    }

    func sendMessage(
      senderUserId _: String,
      threadId: String,
      clientId: String,
      body: String?,
      replyToMessageId: String?,
      attachments: [FriendOutgoingAttachment],
      metadataData: Data?
    ) async -> FriendMessage {
      await Task.yield()
      sentMessageCount += 1
      let createdAt = Date(timeIntervalSince1970: 1_762_000_200 + Double(sentMessageCount))

      let message = FriendMessage(
        id: "ui-test-sent-\(sentMessageCount)",
        threadId: threadId,
        senderUserId: FriendsThreadUITestFixtures.viewerUserId,
        messageType: .user,
        body: body,
        clientId: clientId,
        replyToMessageId: replyToMessageId,
        createdAt: createdAt,
        editedAt: nil,
        deletedAt: nil,
        metadataData: metadataData,
        attachments: attachments.enumerated().map { index, attachment in
          FriendMessageAttachment(
            id: "\(attachment.attachmentId)-\(sentMessageCount)-\(index)",
            attachmentIndex: index,
            kind: .image,
            storageBucket: "ui-testing",
            storagePath: attachment.storagePath,
            mimeType: attachment.mimeType,
            byteSize: attachment.byteSize,
            width: attachment.width,
            height: attachment.height,
            createdAt: createdAt
          )
        },
        reactions: [],
        sendState: .sent,
        failureMessage: nil
      )

      messages.append(message)
      threadSummary = FriendThread(
        id: threadSummary.id,
        kind: threadSummary.kind,
        title: threadSummary.title,
        avatarUrl: threadSummary.avatarUrl,
        metadataData: threadSummary.metadataData,
        counterpartUserId: threadSummary.counterpartUserId,
        counterpartDisplayName: threadSummary.counterpartDisplayName,
        counterpartProfilePictureUrl: threadSummary.counterpartProfilePictureUrl,
        counterpartOAuthAvatarUrl: threadSummary.counterpartOAuthAvatarUrl,
        lastMessageId: message.id,
        lastMessageSenderId: message.senderUserId,
        lastMessageAt: message.createdAt,
        lastMessageBody: message.body,
        lastMessageHasImage: message.attachments.contains(where: { $0.kind == .image }),
        unreadCount: 0,
        muted: threadSummary.muted,
        createdAt: threadSummary.createdAt
      )

      return message
    }

    func editMessage(messageId: String, body: String) async throws -> FriendMessage {
      await Task.yield()
      guard let index = messages.firstIndex(where: { $0.id == messageId }) else {
        throw FriendsMessagingServiceError.httpError(statusCode: 404, message: "Message not found")
      }

      let updated = messages[index].withEditedBody(body, editedAt: Date())
      messages[index] = updated
      return updated
    }

    func deleteMessage(messageId: String) async -> FriendThread {
      await Task.yield()
      messages.removeAll { $0.id == messageId }
      return threadSummary
    }

    func markThreadRead(threadId: String, throughMessageId: String) async
      -> FriendThreadState
    {
      await Task.yield()
      return FriendThreadState(
        threadId: threadId,
        userId: FriendsThreadUITestFixtures.viewerUserId,
        lastReadMessageId: throughMessageId,
        lastReadAt: Date(),
        muted: false,
        updatedAt: Date()
      )
    }

    func setThreadMuted(threadId: String, muted: Bool) async -> FriendThreadState {
      await Task.yield()
      return FriendThreadState(
        threadId: threadId,
        userId: FriendsThreadUITestFixtures.viewerUserId,
        lastReadMessageId: nil,
        lastReadAt: nil,
        muted: muted,
        updatedAt: Date()
      )
    }

    func queueThreadTypingNotification(threadId _: String) async -> Bool {
      await Task.yield()
      return false
    }

    func fetchUnreadDirectMessageCount(userId _: String) async -> Int {
      await Task.yield()
      return 0
    }

    func fetchThreadSummary(threadId _: String) async -> FriendThread {
      await Task.yield()
      return threadSummary
    }

    func fetchThreadState(threadId _: String, userId _: String) async -> FriendThreadState? {
      await Task.yield()
      return nil
    }

    func listThreadStates(threadId _: String) async -> [FriendThreadState] {
      await Task.yield()
      return []
    }

    func fetchMessagePayload(messageId: String) async throws -> FriendMessage {
      await Task.yield()
      guard let message = messages.first(where: { $0.id == messageId }) else {
        throw FriendsMessagingServiceError.httpError(statusCode: 404, message: "Message not found")
      }
      return message
    }

    func fetchMessageSyncPayloadV2(messageId: String) async throws -> FriendMessage {
      try await fetchMessagePayload(messageId: messageId)
    }

    func toggleMessageReaction(
      messageId: String,
      emoji: String,
      attachmentId: String?
    ) async throws -> FriendMessage {
      await Task.yield()
      guard let index = messages.firstIndex(where: { $0.id == messageId }) else {
        throw FriendsMessagingServiceError.httpError(statusCode: 404, message: "Message not found")
      }

      let message = messages[index]
      let updated = message.toggledReaction(emoji: emoji, attachmentId: attachmentId)
      messages[index] = updated
      return updated
    }

    func createAbuseReport(
      threadId _: String,
      reportedUserId _: String,
      messageId _: String?,
      reason _: FriendAbuseReportReason
    ) async {
      await Task.yield()
    }

    func blockUserPair(otherUserId _: String) async {
      await Task.yield()
    }

    /// Keeps the picked image in the chat's image cache, where a sent image is drawn from,
    /// because this fake has no storage to download it from.
    func uploadImageAttachment(threadId _: String, image: ImageAttachment) async
      -> FriendOutgoingAttachment
    {
      await Task.yield()
      let storagePath = "ui-testing/\(image.id).jpg"
      let picture = UIImage(data: image.data)
      if let picture {
        ImageCache.shared.set(
          picture,
          for: FriendsChatImageLoader.cacheURL(for: storagePath, variant: .original),
          policy: .messageAttachment
        )
      }
      return FriendOutgoingAttachment(
        attachmentId: "ui-test-upload",
        storagePath: storagePath,
        mimeType: image.mediaType,
        byteSize: Int64(image.data.count),
        width: picture.map { Int($0.size.width * $0.scale) },
        height: picture.map { Int($0.size.height * $0.scale) }
      )
    }

    func downloadAttachmentData(path _: String) async -> Data {
      await Task.yield()
      return Data()
    }
  }
#endif
