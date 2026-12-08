import SwiftUI
import UIKit
import os

private enum FriendsRoute: AddShiftPathElement {
  case sharer(SharedUser)
  case chat(FriendChatRoute)
  case addShift

  var isChat: Bool {
    if case .chat = self { true } else { false }
  }
}

/// Sharing tab view - displays shifts from users who share with the current user
/// Fetches shared shifts from the Next.js API for proper payroll computation
struct FriendsView: View {  // swiftlint:disable:this explicit_acl explicit_top_level_acl file_types_order type_body_length line_length
  @Environment(AppCoordinator.self) private var coordinator
  @Environment(\.userCurrency) private var currency
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  /// Binding to the selected tab for navigation
  @Binding var selectedTab: MainTabView.Tab

  /// Binding to communicate sharer selection state to parent
  @Binding var hasSelectedSharer: Bool

  @State private var viewModel = SharingViewModel()

  /// Navigation path for push navigation (friend detail slides in from right)
  @State private var navigationPath: [FriendsRoute] = []

  @State private var showAddFriendSheet = false

  /// Dates to highlight in the calendar (from shared shift notification)
  @State private var highlightDates: Set<String> = []

  /// Shift IDs to highlight in the calendar (from changes array in notification)
  @State private var highlightShiftIds: Set<String> = []
  @State private var deepLinkNavigationTask: Task<Void, Never>?
  @State private var pendingChatNavigationTask: Task<Void, Never>?
  @State private var highlightClearTask: Task<Void, Never>?
  @State private var openingThreadUserId: String?
  @State private var openingThreadId: String?
  @State private var pendingChatRoute: FriendChatRoute?
  @State private var pendingChatHighlightUserId: String?
  @State private var activeChatHighlightUserId: String?
  @State private var chatOpenErrorMessage: String?
  @State private var unreadChatUserIds: Set<String> = []
  @State private var bottomedChatUserIds: Set<String> = []
  @State private var unreadChatCountsByUserId: [String: Int] = [:]
  @State private var chatPreviewsByUserId: [String: FriendCardMessagePreview] = [:]
  @State private var typingUserIds: Set<String> = []
  @State private var profileSharer: SharedUser?
  @State private var typingResetTasks: [String: Task<Void, Never>] = [:]
  @State private var latestIncomingMessageIdsByUserId: [String: String] = [:]
  @State private var unreadRefreshTask: Task<Void, Never>?
  @State private var isChatTabBarHidden = false
  @State private var listViewportHeight: CGFloat = 0

  /// Duration to show highlight before auto-clearing (3 seconds)
  private static let highlightDuration: TimeInterval = 3.0
  private static let typingIndicatorTimeout: Duration = .seconds(5)
  private static let typingStopGraceDelay: Duration = .seconds(2)

  private var startupTaskID: String {
    "\(selectedTab.rawValue):\(coordinator.userId ?? "")"
  }

  /// A pushed chat or calendar covers the friend list and its live typing indicators.
  private var isFeedOnScreen: Bool {
    selectedTab == .friends && navigationPath.isEmpty
  }

  private let friendsMessagingService = FriendsMessagingService.shared
  private let friendsMessagesRepository = FriendsMessagesRepository.shared
  private let friendsRealtimeCoordinator = FriendsMessagingRealtimeCoordinator.shared

  private static func normalizedIdentifier(_ value: String?) -> String? {
    guard let value else { return nil }
    let normalized = value.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    return normalized.isEmpty ? nil : normalized
  }

  @MainActor
  private func pushChatRoute(
    _ route: FriendChatRoute,
    highlightedUserId: String?
  ) {
    pendingChatNavigationTask?.cancel()
    isChatTabBarHidden = true

    let normalizedHighlightUserId = Self.normalizedIdentifier(highlightedUserId)
    pendingChatNavigationTask = Task { @MainActor in
      await Task.yield()
      guard !Task.isCancelled else { return }

      activeChatHighlightUserId = normalizedHighlightUserId
      navigationPath.append(.chat(route))
      pendingChatNavigationTask = nil
    }
  }

  var body: some View {
    NavigationStack(path: $navigationPath) {
      ZStack {
        // Background that fills entire screen including safe areas
        TidexAppBackground()

        // Always show sharer list as root content
        sharerListView
          .frame(maxWidth: .infinity, maxHeight: .infinity)
      }
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        friendsToolbarContent
      }
      .navigationDestination(for: FriendsRoute.self) { route in
        switch route {
        case .sharer(let sharer): sharedShiftsDetailDestination(for: sharer)
        case .chat(let route): friendChatDestination(for: route)
        case .addShift: AddShiftScreen()
        }
      }
      .addShiftRoute(on: .friends, path: $navigationPath, hidesTabBar: isChatTabBarHidden)
      .adaptiveToolbarTransaction()
    }
    .task(id: startupTaskID) {
      guard selectedTab == .friends else { return }
      refreshChatMetadata()
      await refreshFeedPlacements()
      await viewModel.loadSharers()
      guard !Task.isCancelled, selectedTab == .friends else { return }
      scheduleChatMetadataRefresh()
      await syncTypingSubscriptions()
    }
    .reloadOnChange(
      of: "sharing:friendsBootstrap",
      args: [
        "payroll_revision": "2026-11",
        "preview_start_date": SharingService.friendsPreviewRange().start,
        "preview_end_date": SharingService.friendsPreviewRange().end,
      ]
    ) { await viewModel.loadSharers() }
    .onReceive(NotificationCenter.default.publisher(for: .tabReselected)) { notification in
      // Handle tab reselection - if sharing tab is tapped again while viewing a sharer,
      // navigate back to the sharer list
      guard let tab = notification.userInfo?["tab"] as? MainTabView.Tab,
        tab == .friends,
        !navigationPath.isEmpty
      else {
        return
      }

      navigationPath = []
      viewModel.deselectSharer()
    }
    .sheet(isPresented: $showAddFriendSheet) {
      AddFriendSheet(
        initialSnapshot: viewModel.hasFinishedInitialSharersLoad
          ? viewModel.managementSnapshot : nil,
        onBootstrapRefresh: { bootstrap in
          await viewModel.applyFriendsTabBootstrap(bootstrap)
        }
      )
    }
    .onChange(of: coordinator.pendingDeepLink) { _, deepLink in
      handlePendingDeepLink(deepLink)
    }
    .onAppear {
      // Handle any pending deep link on initial appearance
      friendsRealtimeCoordinator.setFriendsFeedVisible(isFeedOnScreen)
      handlePendingDeepLink(coordinator.pendingDeepLink)
      hasSelectedSharer = viewModel.selectedSharer != nil
    }
    .onChange(of: navigationPath) { _, path in
      friendsRealtimeCoordinator.setFriendsFeedVisible(isFeedOnScreen)
      // A friend's calendar opened from a chat sits above the chat, so check the whole stack.
      isChatTabBarHidden = pendingChatRoute != nil || path.contains(where: \.isChat)
      // When user navigates back (automatic back button or swipe), deselect sharer
      if path.isEmpty {
        activeChatHighlightUserId = nil
        if viewModel.selectedSharer != nil {
          viewModel.deselectSharer()
        }
        hasSelectedSharer = false
        schedulePendingChatNavigationIfNeeded()
      }
    }
    .onChange(of: coordinator.userId) { _, _ in
      scheduleChatMetadataRefresh()
      Task {
        await syncTypingSubscriptions()
      }
    }
    .onChange(of: selectedTab) { _, newTab in
      guard newTab == .friends else {
        friendsRealtimeCoordinator.setFriendsFeedVisible(false)
        Task {
          await stopTypingSubscriptions()
        }
        return
      }
      friendsRealtimeCoordinator.setFriendsFeedVisible(isFeedOnScreen)
      handlePendingDeepLink(coordinator.pendingDeepLink)
      refreshChatMetadata()
      Task {
        await resubscribeTypingSubscriptions()
      }
    }
    .onReceive(
      NotificationCenter.default.publisher(for: Notification.Name("friendsVisibilityChanged"))
    ) { notification in
      if let blockedUserId = notification.userInfo?["blockedUserId"] as? String {
        viewModel.handleBlockedUser(blockedUserId)
      }
      if let unblockedUserId = notification.userInfo?["unblockedUserId"] as? String {
        viewModel.handleUnblockedUser(unblockedUserId)
      }
      scheduleChatMetadataRefresh()
      if notification.userInfo?["source"] as? String == "manageSheetBootstrapApplied" {
        return
      }
      Task {
        await viewModel.loadSharers(forceRefreshPreviews: true)
      }
    }
    .onReceive(NotificationCenter.default.publisher(for: .friendsThreadDidUpdate)) { _ in
      scheduleChatMetadataRefresh()
      Task {
        await syncTypingSubscriptions()
      }
    }
    .onReceive(NotificationCenter.default.publisher(for: .friendFeedPlacementDidChange)) { _ in
      scheduleChatMetadataRefresh()
    }
    .onReceive(NotificationCenter.default.publisher(for: .friendsThreadTypingDidChange)) {
      notification in
      guard
        let threadId = notification.userInfo?["threadId"] as? String,
        let userId = notification.userInfo?["userId"] as? String,
        let isTyping = notification.userInfo?["isTyping"] as? Bool,
        let normalizedUserId = Self.normalizedIdentifier(userId)
      else {
        return
      }

      let normalizedViewerUserId = Self.normalizedIdentifier(coordinator.getCurrentUserId())
      guard normalizedUserId != normalizedViewerUserId else { return }

      handleTypingIndicatorChange(
        threadId: threadId,
        userId: normalizedUserId,
        isTyping: isTyping
      )
    }
    .onReceive(NotificationCenter.default.publisher(for: .tidexDidBecomeActive)) {
      _ in
      guard selectedTab == .friends else { return }
      scheduleChatMetadataRefresh()
    }
    .onDisappear {
      deepLinkNavigationTask?.cancel()
      deepLinkNavigationTask = nil
      pendingChatNavigationTask?.cancel()
      pendingChatNavigationTask = nil
      highlightClearTask?.cancel()
      highlightClearTask = nil
      unreadRefreshTask?.cancel()
      unreadRefreshTask = nil
      typingResetTasks.values.forEach { $0.cancel() }
      typingResetTasks.removeAll()
      typingUserIds.removeAll()
      friendsRealtimeCoordinator.setFriendsFeedVisible(false)
      friendsRealtimeCoordinator.setVisibleThreadIds([])
    }
    .alert(
      String(localized: .friendsChatOpenFailed),
      isPresented: .init(
        get: { chatOpenErrorMessage != nil },
        set: {
          if !$0 { chatOpenErrorMessage = nil }
        }
      )
    ) {
      Button(String(localized: .commonDone), role: .cancel) {
        chatOpenErrorMessage = nil
      }
    } message: {
      Text(chatOpenErrorMessage ?? String(localized: .friendsChatOpenFailed))
    }
    .alert(
      String(localized: .sharingErrorShareBack),
      isPresented: .init(
        get: { viewModel.shareBackErrorMessage != nil },
        set: { if !$0 { viewModel.shareBackErrorMessage = nil } }
      )
    ) {
      Button(String(localized: .commonOk), role: .cancel) {}
    } message: {
      Text(viewModel.shareBackErrorMessage ?? "")
    }
  }

  // MARK: - Deep Link Handling

  /// Handle pending deep link from AppCoordinator
  /// Navigates to a specific sharer, opens a friend's profile, or opens the add friend sheet
  private func handlePendingDeepLink(_ deepLink: AppCoordinator.DeepLink?) {
    // swiftlint:disable:next conditional_returns_on_newline
    guard selectedTab == .friends, let deepLink else { return }

    switch deepLink {
    case .sharing(let sharerId, let dates, let changes):
      if let sharerId {
        handleSharingDeepLink(sharerId: sharerId, dates: dates, changes: changes)
      }
      coordinator.clearPendingDeepLink()

    case .sharingManage(let highlightId):
      coordinator.clearPendingDeepLink()
      guard let highlightId else {
        showAddFriendSheet = true
        return
      }
      handleSharingManageDeepLink(highlightId: highlightId)

    case .friendChat(
      let threadId,
      let messageId,
      let senderUserId,
      let typingUserId,
      let navigationRequestId
    ):
      deepLinkNavigationTask?.cancel()
      deepLinkNavigationTask = Task { @MainActor in
        await openChat(
          threadId: threadId,
          initialMessageId: messageId,
          notificationSenderUserId: senderUserId,
          notificationTypingUserId: typingUserId,
          navigationRequestId: navigationRequestId
        )
      }
      coordinator.clearPendingDeepLink()

    case .shifts, .addShift, .settings, .feedback, .adminFeedback, .adminReport, .clockOut, .invite:
      // Not handled here. ShiftsView, AddShiftView, DashboardView and MainTabView own these.
      break
    }
  }

  private func handleSharingDeepLink(
    sharerId: String,
    dates: [String]?,
    changes: [AppCoordinator.ShiftChange]?
  ) {
    // Wait for sharers to load, then select the sharer
    deepLinkNavigationTask?.cancel()
    deepLinkNavigationTask = Task { @MainActor in
      // Wait for sharers to be loaded if still loading
      await viewModel.waitForSharersLoaded()
      guard !Task.isCancelled else { return }

      // Find and select the sharer
      guard
        let sharer = (viewModel.sharers + viewModel.hiddenSharers).first(where: {
          $0.id == sharerId
        })
      else { return }

      // Opened from a chat, keep the chat underneath so going back returns to it.
      if navigationPath.last?.isChat != true {
        navigationPath = []
      }
      viewModel.selectSharer(sharer)
      navigationPath.append(.sharer(sharer))

      // Extract shift IDs for precise highlighting (excludes deleted shifts)
      if let changes, !changes.isEmpty {
        let shiftIds = changes.filter { $0.op != "deleted" }.map(\.shiftId)
        highlightShiftIds = Set(shiftIds)
      }

      if let dates {
        applyDeepLinkHighlightDates(dates)
      }

      await viewModel.loadShiftsForSelectedSharer()

      if !highlightDates.isEmpty || !highlightShiftIds.isEmpty {
        scheduleHighlightAutoClear()
      }
    }
  }

  /// If dates were provided, navigates to the month of the first date and sets the highlight.
  private func applyDeepLinkHighlightDates(_ dates: [String]) {
    guard let firstDate = dates.first, let date = Date.fromISODateString(firstDate) else {
      return
    }
    let calendar = Calendar.gregorianCurrent
    let components = calendar.dateComponents([.year, .month], from: date)
    if let year = components.year, let month = components.month {
      // Navigate to the month containing the highlighted shifts
      SharedMonthContext.shared.navigateTo(year: year, month: month)
    }

    // Set highlight dates for the calendar (fallback for older payloads without shift IDs)
    highlightDates = Set(dates)
  }

  private func handleSharingManageDeepLink(highlightId: String) {
    // A named friend has their settings on their profile. Anyone else
    // (blocked, or not loaded) is reachable from the add friend sheet.
    deepLinkNavigationTask?.cancel()
    deepLinkNavigationTask = Task { @MainActor in
      await viewModel.waitForSharersLoaded()
      guard !Task.isCancelled else { return }

      if let sharer = (viewModel.sharers + viewModel.hiddenSharers).first(where: {
        $0.id == highlightId
      }) {
        navigationPath = []
        profileSharer = sharer
      } else {
        showAddFriendSheet = true
      }
    }
  }

  private func scheduleHighlightAutoClear() {
    highlightClearTask?.cancel()
    highlightClearTask = Task { @MainActor in
      do {
        try await Task.sleep(for: .seconds(Self.highlightDuration))
      } catch {
        return
      }
      guard !Task.isCancelled else { return }
      withAnimation(.easeOut(duration: 0.3)) {
        highlightDates = []
        highlightShiftIds = []
      }
      highlightClearTask = nil
    }
  }

  // MARK: - Sharer List

  private var sharerListView: some View {
    ScrollView {  // swiftlint:disable:this closure_body_length
      VStack(spacing: Spacing.md) {  // swiftlint:disable:this closure_body_length
        // Sharer list
        SharerListView(
          sharers: viewModel.sharers,
          hiddenSharers: viewModel.hiddenSharers,
          chatOnlyUserIds: viewModel.chatOnlyUserIds,
          typingUserIds: typingUserIds,
          unreadChatUserIds: unreadChatUserIds,
          bottomedUserIds: bottomedChatUserIds,
          unreadChatCountsByUserId: unreadChatCountsByUserId,
          chatPreviewsByUserId: chatPreviewsByUserId,
          selectedSharer: viewModel.selectedSharer,
          shiftPreviews: viewModel.shiftPreviews,
          isLoading: viewModel.isLoadingSharers,
          isLoadingPreviews: viewModel.isLoadingPreviews,
          hasFinishedInitialLoad: viewModel.hasFinishedInitialSharersLoad,
          isRefreshing: viewModel.isRefreshing,
          onSelectSharer: { sharer in
            viewModel.selectSharer(sharer)
            navigationPath.append(.sharer(sharer))
          },
          onMessageTap: { sharer in
            Task {
              await openChat(for: sharer)
            }
          },
          onProfileRequested: { sharer in
            profileSharer = sharer
          },
          highlightedChatUserId: activeChatHighlightUserId,
          openingThreadUserId: openingThreadUserId,
          shareBackUserIds: viewModel.shareBackUserIds,
          sharingBackUserId: viewModel.sharingBackUserId,
          onShareBack: { sharer in
            Task { await viewModel.shareBack(with: sharer.id) }
          },
          onInvite: inviteFriend,
          onAddByIdentifier: {
            showAddFriendSheet = true
          },
          loadErrorMessage: viewModel.sharersLoadErrorMessage,
          onRetry: {
            Task { await refreshFriendsTab() }
          },
          viewportHeight: max(listViewportHeight - Spacing.md - Spacing.xl, 0)
        )
      }
      .frame(maxWidth: AdaptiveMaxWidth.tabContent)
      .padding(.top, Spacing.md)
      .padding(.bottom, Spacing.xl)
      .frame(maxWidth: .infinity)
    }
    .onGeometryChange(for: CGFloat.self) {
      $0.size.height
    } action: {
      listViewportHeight = $0
    }
    .refreshable {
      await refreshFriendsTab()
    }
    .sheet(item: $profileSharer) { sharer in
      FriendProfileView(
        sharedUser: sharer,
        onVisibilityChange: {
          Task {
            await viewModel.loadSharers(forceRefreshPreviews: true)
          }
        },
        onFeedPlacementChange: {
          scheduleChatMetadataRefresh()
        },
        onMessageTapped: {
          profileSharer = nil
          Task {
            await openChat(for: sharer)
          }
        }
      )
      .presentationDetents([.medium, .large])
      .presentationDragIndicator(.visible)
    }
  }

  @ToolbarContentBuilder
  private var friendsToolbarContent: some ToolbarContent {
    TabTitleToolbarItem(title: .tabsSharing)
    ToolbarItem(placement: .topBarTrailing) {
      Menu {
        Button(action: inviteFriend) {
          Label(String(localized: .sharingInviteAction), systemImage: "link")
        }
        Button {
          showAddFriendSheet = true
        } label: {
          Label(String(localized: .sharingAddByIdentifier), systemImage: "at")
        }
      } label: {
        Label(String(localized: .sharingAddFriend), systemImage: "person.badge.plus")
      }
    }
  }

  private func inviteFriend() {
    guard let userId = coordinator.userId else { return }
    FriendInvite.presentShareSheet(for: userId)
  }

  private func sharedShiftsDetailDestination(for sharer: SharedUser) -> some View {
    SharedShiftsDetailView(
      sharer: sharer,
      viewModel: viewModel,
      highlightDates: $highlightDates,
      highlightShiftIds: $highlightShiftIds,
      onMessageTapped: { sharedUser in
        Task {
          await openChat(for: sharedUser)
        }
      },
      onSendToChatCompleted: { result in
        handleSendToChatCompleted(result)
      },
      onFeedPlacementChange: {
        scheduleChatMetadataRefresh()
      }
    )
    .toolbarRole(.editor)
    .onAppear {
      hasSelectedSharer = true
    }
  }

  private func friendChatDestination(for route: FriendChatRoute) -> some View {
    FriendsThreadView(
      route: route,
      viewerUserId: coordinator.getCurrentUserId() ?? ""
    )
    .id(route.threadId)
    .onAppear {
      hasSelectedSharer = false
    }
    .onDisappear {
      activeChatHighlightUserId = nil
      hasSelectedSharer = viewModel.selectedSharer != nil
    }
  }

  private func handleSendToChatCompleted(_ result: SendShiftToChatResult) {
    let recipientAvatarUrl: String? = result.recipient.avatarURL?.absoluteString
    let threadDisplayName: String? = result.thread.counterpartDisplayName?
      .trimmingCharacters(in: .whitespacesAndNewlines)
    let fallbackDisplayName: String =
      if let threadDisplayName, !threadDisplayName.isEmpty {
        threadDisplayName
      } else {
        result.recipient.displayName
      }
    let route: FriendChatRoute = FriendChatRoute(
      thread: result.thread,
      fallbackDisplayName: fallbackDisplayName,
      fallbackAvatarUrl: result.thread.counterpartAvatarUrl ?? recipientAvatarUrl
    )
    navigateToChatRoute(
      route,
      highlightedUserId: result.thread.counterpartUserId ?? result.recipient.id,
      resetNavigationFirst: true
    )
  }

  private func refreshFriendsTab() async {
    let refreshTask = Task { @MainActor in
      await viewModel.refresh()
    }

    _ = await refreshTask.result

    Task { @MainActor in
      await syncTypingSubscriptions()
      scheduleChatMetadataRefresh()
    }
  }

  private func openChat(for sharedUser: SharedUser) async {
    guard openingThreadUserId == nil else { return }

    openingThreadUserId = sharedUser.id
    defer { openingThreadUserId = nil }

    do {
      let thread = try await friendsMessagingService.getOrCreateDirectThread(
        otherUserId: sharedUser.id)
      let route = FriendChatRoute(
        thread: thread,
        fallbackDisplayName: sharedUser.displayName,
        fallbackAvatarUrl: sharedUser.avatarUrl
      )
      pushChatRoute(route, highlightedUserId: sharedUser.id)
    } catch let error as FriendsMessagingServiceError
      where isBlockedDirectThreadCreationError(error)
    {
      activeChatHighlightUserId = nil
      viewModel.handleBlockedUser(sharedUser.id)
      scheduleChatMetadataRefresh()
      Task {
        await viewModel.loadSharers(forceRefreshPreviews: true)
      }
    } catch {
      activeChatHighlightUserId = nil
      Logger(subsystem: "com.tidex.app", category: "FriendsView")
        .error("Failed to open chat: \(error.localizedDescription, privacy: .private)")
      chatOpenErrorMessage = ErrorTranslations.translate(error)
    }
  }

  private func openChat(
    threadId: String,
    initialMessageId: String? = nil,
    notificationSenderUserId: String? = nil,
    notificationTypingUserId: String? = nil,
    navigationRequestId: UUID? = nil
  ) async {
    guard openingThreadId == nil else { return }

    openingThreadId = threadId
    defer { openingThreadId = nil }

    let isNotificationOpen =
      navigationRequestId != nil
      || (initialMessageId?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false)
      || (notificationSenderUserId?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false)

    do {
      if isNotificationOpen {
        let route = makeImmediateChatRoute(
          threadId: threadId,
          initialMessageId: initialMessageId,
          notificationSenderUserId: notificationSenderUserId,
          notificationTypingUserId: notificationTypingUserId,
          navigationRequestId: navigationRequestId
        )

        let highlightedUserId =
          route.counterpartUserId.isEmpty
          ? notificationSenderUserId
          : route.counterpartUserId
        navigateToChatRoute(
          route,
          highlightedUserId: highlightedUserId,
          resetNavigationFirst: true
        )
        return
      }

      let snapshot = try await friendsMessagingService.fetchThreadSyncSnapshotV2(
        threadId: threadId,
        messageLimit: 50
      )
      guard !Task.isCancelled else { return }

      if let viewerUserId = coordinator.getCurrentUserId() {
        await friendsMessagesRepository.saveThread(from: snapshot, for: viewerUserId)
        await friendsMessagesRepository.saveMessages(
          snapshot.messages,
          in: threadId,
          for: viewerUserId
        )
        await friendsMessagesRepository.saveThreadState(snapshot.viewerState)
        guard !Task.isCancelled else { return }
      }

      let route = FriendChatRoute(
        thread: snapshot.thread,
        fallbackDisplayName: snapshot.thread.counterpartDisplayName
          ?? String(localized: .sharingFriendsTitle),
        fallbackAvatarUrl: snapshot.thread.counterpartAvatarUrl,
        initialMessageId: initialMessageId,
        notificationSenderUserId: notificationSenderUserId,
        notificationTypingUserId: notificationTypingUserId,
        navigationRequestId: navigationRequestId
      )

      navigateToChatRoute(
        route,
        highlightedUserId: snapshot.thread.counterpartUserId,
        resetNavigationFirst: true
      )
    } catch is CancellationError {
      return
    } catch {
      activeChatHighlightUserId = nil
      Logger(subsystem: "com.tidex.app", category: "FriendsView")
        .error("Failed to open chat: \(error.localizedDescription, privacy: .private)")
      chatOpenErrorMessage = ErrorTranslations.translate(error)
    }
  }

  private func makeImmediateChatRoute(
    threadId: String,
    initialMessageId: String?,
    notificationSenderUserId: String?,
    notificationTypingUserId: String?,
    navigationRequestId: UUID?
  ) -> FriendChatRoute {
    let cachedThread =
      coordinator.getCurrentUserId().flatMap {
        friendsMessagesRepository.getThread(id: threadId, viewerUserId: $0)
      }
      ?? FriendThread(
        id: threadId,
        kind: .direct,
        title: nil,
        avatarUrl: nil,
        metadataData: nil,
        counterpartUserId: notificationSenderUserId,
        counterpartDisplayName: nil,
        counterpartProfilePictureUrl: nil,
        counterpartOAuthAvatarUrl: nil,
        lastMessageId: nil,
        lastMessageSenderId: nil,
        lastMessageAt: nil,
        lastMessageBody: nil,
        lastMessageHasImage: false,
        unreadCount: 0,
        muted: false,
        createdAt: Date()
      )

    return FriendChatRoute(
      thread: cachedThread,
      fallbackDisplayName: cachedThread.counterpartDisplayName
        ?? String(localized: .sharingFriendsTitle),
      fallbackAvatarUrl: cachedThread.counterpartAvatarUrl,
      initialMessageId: initialMessageId,
      notificationSenderUserId: notificationSenderUserId,
      notificationTypingUserId: notificationTypingUserId,
      navigationRequestId: navigationRequestId
    )
  }

  private func navigateToChatRoute(
    _ route: FriendChatRoute,
    highlightedUserId: String?,
    resetNavigationFirst: Bool
  ) {
    pendingChatNavigationTask?.cancel()

    let normalizedHighlightUserId = Self.normalizedIdentifier(highlightedUserId)

    guard resetNavigationFirst else {
      viewModel.deselectSharer()
      hasSelectedSharer = false
      pendingChatRoute = nil
      pendingChatHighlightUserId = nil
      pushChatRoute(route, highlightedUserId: normalizedHighlightUserId)
      return
    }

    pendingChatRoute = route
    pendingChatHighlightUserId = normalizedHighlightUserId

    if navigationPath.isEmpty {
      schedulePendingChatNavigationIfNeeded()
    } else {
      navigationPath = []
    }
  }

  private func schedulePendingChatNavigationIfNeeded() {
    guard navigationPath.isEmpty, pendingChatRoute != nil else { return }

    pendingChatNavigationTask?.cancel()
    pendingChatNavigationTask = Task { @MainActor in
      await Task.yield()
      guard !Task.isCancelled, navigationPath.isEmpty, let route = pendingChatRoute else { return }

      let highlightUserId = pendingChatHighlightUserId
      pendingChatRoute = nil
      pendingChatHighlightUserId = nil
      viewModel.deselectSharer()
      hasSelectedSharer = false
      isChatTabBarHidden = true
      activeChatHighlightUserId = highlightUserId
      navigationPath.append(.chat(route))
      pendingChatNavigationTask = nil
    }
  }

  private func isBlockedDirectThreadCreationError(_ error: FriendsMessagingServiceError) -> Bool {
    guard case .httpError(let statusCode, let message) = error else {
      return false
    }

    let normalizedMessage = message?.lowercased() ?? ""
    return statusCode == 400 && normalizedMessage.contains("not allowed for this user pair")
  }

  private func refreshChatMetadata() {
    guard let viewerUserId = coordinator.getCurrentUserId(), !viewerUserId.isEmpty else {
      withAnimation(reduceMotion ? nil : .spring(duration: 0.35, bounce: 0.12)) {
        unreadChatUserIds = []
        unreadChatCountsByUserId = [:]
        chatPreviewsByUserId = [:]
      }
      return
    }

    let directThreads =
      friendsMessagesRepository
      .getThreads(for: viewerUserId)
      .filter { $0.kind == .direct }

    var nextUnreadChatCountsByUserId: [String: Int] = [:]
    var nextChatPreviewsByUserId: [String: FriendCardMessagePreview] = [:]
    var nextLatestIncomingMessageIdsByUserId: [String: String] = [:]
    var usersWithNewIncomingMessages: Set<String> = []

    for thread in directThreads {
      guard let counterpartUserId = Self.normalizedIdentifier(thread.counterpartUserId) else {
        continue
      }

      if thread.unreadCount > 0 {
        nextUnreadChatCountsByUserId[counterpartUserId] = thread.unreadCount
      }

      if nextChatPreviewsByUserId[counterpartUserId] == nil,
        let preview = makeChatPreview(from: thread, viewerUserId: viewerUserId)
      {
        nextChatPreviewsByUserId[counterpartUserId] = preview
      }

      if let latestIncomingMessageId = latestIncomingMessageId(
        in: thread, counterpartUserId: counterpartUserId)
      {
        nextLatestIncomingMessageIdsByUserId[counterpartUserId] = latestIncomingMessageId
        if latestIncomingMessageIdsByUserId[counterpartUserId] != latestIncomingMessageId {
          usersWithNewIncomingMessages.insert(counterpartUserId)
        }
      }
    }

    for userId in usersWithNewIncomingMessages {
      typingResetTasks[userId]?.cancel()
      typingResetTasks[userId] = nil
    }

    withAnimation(reduceMotion ? nil : .spring(duration: 0.35, bounce: 0.12)) {
      unreadChatCountsByUserId = nextUnreadChatCountsByUserId
      unreadChatUserIds = Set(nextUnreadChatCountsByUserId.keys)
      chatPreviewsByUserId = nextChatPreviewsByUserId
      latestIncomingMessageIdsByUserId = nextLatestIncomingMessageIdsByUserId
      typingUserIds =
        typingUserIds
        .subtracting(usersWithNewIncomingMessages)
        .intersection(
          Set(directThreads.compactMap { Self.normalizedIdentifier($0.counterpartUserId) }))
    }
  }

  private func scheduleChatMetadataRefresh() {
    unreadRefreshTask?.cancel()
    unreadRefreshTask = Task { @MainActor in
      try? await Task.sleep(for: .milliseconds(120))
      guard !Task.isCancelled else { return }
      refreshChatMetadata()
      await refreshFeedPlacements()
    }
  }

  private func refreshFeedPlacements() async {
    guard let viewerUserId = coordinator.getCurrentUserId(), !viewerUserId.isEmpty else {
      withAnimation(reduceMotion ? nil : .spring(duration: 0.35, bounce: 0.12)) {
        bottomedChatUserIds = []
      }
      return
    }

    let nextBottomedUserIds = await friendsMessagesRepository.getActiveBottomedFriendIds(
      for: viewerUserId
    )
    withAnimation(reduceMotion ? nil : .spring(duration: 0.35, bounce: 0.12)) {
      bottomedChatUserIds = nextBottomedUserIds
    }
  }

  private func syncTypingSubscriptions() async {
    guard let viewerUserId = coordinator.getCurrentUserId(), !viewerUserId.isEmpty else {
      friendsRealtimeCoordinator.setVisibleThreadIds([])
      await MainActor.run {
        typingResetTasks.values.forEach { $0.cancel() }
        typingResetTasks.removeAll()
        typingUserIds.removeAll()
      }
      return
    }

    let directThreadIds =
      friendsMessagesRepository
      .getThreads(for: viewerUserId)
      .filter { $0.kind == .direct }
      .map(\.id)

    friendsRealtimeCoordinator.setVisibleThreadIds(directThreadIds)
  }

  private func resubscribeTypingSubscriptions() async {
    await stopTypingSubscriptions()
    scheduleChatMetadataRefresh()
    await syncTypingSubscriptions()
  }

  private func stopTypingSubscriptions() async {
    friendsRealtimeCoordinator.setVisibleThreadIds([])
    await MainActor.run {
      typingResetTasks.values.forEach { $0.cancel() }
      typingResetTasks.removeAll()
      typingUserIds.removeAll()
    }
  }

  private func handleTypingIndicatorChange(threadId: String, userId: String, isTyping: Bool) {
    guard
      let viewerUserId = Self.normalizedIdentifier(coordinator.getCurrentUserId()),
      let normalizedUserId = Self.normalizedIdentifier(userId),
      normalizedUserId != viewerUserId,
      let thread = friendsMessagesRepository.getThread(id: threadId, viewerUserId: viewerUserId),
      thread.kind == .direct
    else {
      return
    }

    if let counterpartUserId = Self.normalizedIdentifier(thread.counterpartUserId),
      counterpartUserId != normalizedUserId
    {
      return
    }

    typingResetTasks[normalizedUserId]?.cancel()

    if isTyping {
      if !typingUserIds.contains(normalizedUserId),
        let typingSharer = (viewModel.sharers + viewModel.hiddenSharers).first(where: {
          Self.normalizedIdentifier($0.id) == normalizedUserId
        })
      {
        AccessibilityNotification.Announcement(
          String(localized: .friendsAccessibilityTyping(typingSharer.firstNameOnly))
        ).post()
      }
      _ = withAnimation(reduceMotion ? nil : .spring(duration: 0.35, bounce: 0.12)) {
        typingUserIds.insert(normalizedUserId)
      }

      typingResetTasks[normalizedUserId] = Task { @MainActor in
        try? await Task.sleep(for: Self.typingIndicatorTimeout)
        guard !Task.isCancelled else { return }
        _ = withAnimation(reduceMotion ? nil : .spring(duration: 0.35, bounce: 0.12)) {
          typingUserIds.remove(normalizedUserId)
        }
        typingResetTasks[normalizedUserId] = nil
      }
    } else {
      typingResetTasks[normalizedUserId] = Task { @MainActor in
        try? await Task.sleep(for: Self.typingStopGraceDelay)
        guard !Task.isCancelled else { return }
        _ = withAnimation(reduceMotion ? nil : .spring(duration: 0.35, bounce: 0.12)) {
          typingUserIds.remove(normalizedUserId)
        }
        typingResetTasks[normalizedUserId] = nil
      }
    }
  }

  private func latestIncomingMessageId(in thread: FriendThread, counterpartUserId: String)
    -> String?
  {
    guard
      let lastMessageId = thread.lastMessageId,
      let lastMessageSenderId = Self.normalizedIdentifier(thread.lastMessageSenderId),
      lastMessageSenderId == counterpartUserId
    else {
      return nil
    }

    return lastMessageId.trimmingCharacters(in: .whitespacesAndNewlines)
  }

  private func makeChatPreview(from thread: FriendThread, viewerUserId: String)
    -> FriendCardMessagePreview?
  {
    guard let lastMessageId = thread.lastMessageId else { return nil }

    let lastMessage = friendsMessagesRepository.getMessage(
      id: lastMessageId, viewerUserId: viewerUserId)
    let previewText = (lastMessage?.previewText ?? thread.lastMessagePreviewText)?
      .trimmingCharacters(in: .whitespacesAndNewlines)

    guard let previewText, !previewText.isEmpty else { return nil }

    let previewTimestamp = lastMessage?.createdAt ?? thread.lastMessageAt ?? thread.createdAt

    return FriendCardMessagePreview(
      text: previewText,
      timestamp: previewTimestamp,
      state: makeChatPreviewState(
        thread: thread,
        viewerUserId: viewerUserId,
        lastMessage: lastMessage
      )
    )
  }

  private func makeChatPreviewState(
    thread: FriendThread,
    viewerUserId: String,
    lastMessage: FriendMessage?
  ) -> FriendCardMessageState {
    let isOutgoing =
      lastMessage?.senderUserId == viewerUserId
      || (lastMessage == nil && thread.lastMessageSenderId == viewerUserId)

    if isOutgoing {
      switch lastMessage?.sendState {
      case .sending:
        return .outgoingSending

      case .failed:
        return .outgoingFailed

      case .sent, .none:
        break
      }

      let counterpartState =
        thread.counterpartUserId.flatMap {
          friendsMessagesRepository.getThreadState(threadId: thread.id, viewerUserId: $0)
        }

      return hasOpenedLastMessage(
        lastMessageId: thread.lastMessageId,
        lastMessageTimestamp: thread.lastMessageAt ?? thread.createdAt,
        state: counterpartState
      )
        ? .outgoingOpened
        : .outgoingSent
    }

    if thread.unreadCount > 0 {
      return .incomingUnread
    }

    return .incomingOpened
  }

  private func hasOpenedLastMessage(
    lastMessageId: String?,
    lastMessageTimestamp: Date,
    state: FriendThreadState?
  ) -> Bool {
    guard let state else { return false }

    if let lastMessageId, state.lastReadMessageId == lastMessageId {
      return true
    }

    guard let lastReadAt = state.lastReadAt else { return false }
    return lastReadAt >= lastMessageTimestamp
  }

}

// MARK: - Shared Shifts Detail View (pushed from friend list)

/// Detail view shown when tapping a friend card
/// Displays the friend's shifts in a calendar/list with month navigation
private struct SharedShiftsDetailView: View {
  let sharer: SharedUser
  var viewModel: SharingViewModel
  @Binding var highlightDates: Set<String>
  @Binding var highlightShiftIds: Set<String>
  let onMessageTapped: (SharedUser) -> Void
  let onSendToChatCompleted: (SendShiftToChatResult) -> Void
  let onFeedPlacementChange: () -> Void

  @Environment(\.dismiss) private var dismiss
  @Environment(\.userCurrency) private var fallbackCurrency
  @AppStorage("shiftsViewMode") private var showListView = false
  @State private var showProfile = false
  @State private var shouldNavigateBack = false
  @State private var visibleContextOwnerToken = UUID()

  private var effectiveCurrency: String {
    viewModel.sharedCurrency ?? fallbackCurrency
  }

  @ViewBuilder
  private var loadErrorBanner: some View {
    if viewModel.sharedShifts.isEmpty, let message = viewModel.sharedShiftsLoadErrorMessage {
      ErrorBanner(message: message, onRetry: { viewModel.retrySelectedSharerShifts() })
        .contentMargins(for: .container, edges: .horizontal)
        .padding(.bottom, Spacing.sm)
    }
  }

  var body: some View {
    ZStack {
      Color.tidexBackground
        .ignoresSafeArea()

      SharedShiftsListView(
        sharer: sharer,
        shifts: viewModel.sharedShifts,
        boundaryShifts: viewModel.sharedBoundaryShifts,
        jobs: viewModel.sharedJobs,
        year: viewModel.committedYear,
        month: viewModel.committedMonth,
        phase: viewModel.transitionPhase,
        isLoading: viewModel.isLoadingShifts,
        isContentReady: viewModel.hasResolvedSelectedSharerShifts,
        ownerTimeZone: viewModel.sharedOwnerTimeZone,
        nextShift: viewModel.shiftPreviews[sharer.id]?.shift,
        highlightDates: highlightDates,
        highlightShiftIds: highlightShiftIds,
        isSuperimposing: viewModel.isSuperimposing,
        userHoursByDate: viewModel.userHoursByDate,
        userShiftsByDate: viewModel.userShiftsByDate,
        userEarningsByDate: viewModel.userEarningsByDate,
        onPreviousMonth: {
          viewModel.goToPreviousMonth()
        },
        onNextMonth: {
          viewModel.goToNextMonth()
        },
        onSendToChatCompleted: { result in
          onSendToChatCompleted(result)
        }
      )
      .frame(maxWidth: showListView ? AdaptiveMaxWidth.tabContent : .infinity)
      .frame(maxWidth: .infinity)
      .environment(\.userCurrency, effectiveCurrency)
    }
    .safeAreaInset(edge: .bottom) { loadErrorBanner }
    .onAppear {
      SensitiveContentPresentationState.shared.setVisibleContext(
        .sharedCalendar(ownerId: sharer.id, ownerToken: visibleContextOwnerToken)
      )
    }
    .reloadOnChange(
      of: "sharing:sharedMonth",
      args: [
        "payroll_revision": "2026-11",
        "owner_id": sharer.id,
        "year": Double(viewModel.committedYear),
        "month": Double(viewModel.committedMonth),
      ],
      id: "\(sharer.id)-\(viewModel.committedYear)-\(viewModel.committedMonth)"
    ) { await viewModel.loadShiftsForSelectedSharer() }
    .onDisappear {
      SensitiveContentPresentationState.shared.clearVisibleContextIfOwnedBySharedCalendar(
        visibleContextOwnerToken
      )
    }
    .navigationBarTitleDisplayMode(.inline)
    .toolbar {
      // Superimpose toggle
      if !showListView {
        ToolbarItem(placement: .topBarTrailing) {
          Button {
            viewModel.toggleSuperimpose()
          } label: {
            superimposeToggleLabel
              .font(.tidexFootnoteMedium)
              .foregroundStyle(
                viewModel.isSuperimposing ? Color.tidexBlueText : Color.tidexTextMuted)
          }
        }

        ToolbarSpacer(.fixed, placement: .topBarTrailing)
      }

      // Friend display using UserMenuButton - tapping opens profile
      ToolbarItem(placement: .topBarTrailing) {
        UserMenuButton(
          displayName: sharer.displayName,
          avatarUrl: sharer.avatarUrl,
          onTap: { showProfile = true }
        )
        .fixedSize(horizontal: true, vertical: false)
      }
    }
    .sheet(
      isPresented: $showProfile,
      onDismiss: {
        if shouldNavigateBack {
          shouldNavigateBack = false
          dismiss()
        }
      }
    ) {
      FriendProfileView(
        sharedUser: sharer,
        onVisibilityChange: {
          Task {
            await viewModel.loadSharers(forceRefreshPreviews: true)
          }
        },
        onFeedPlacementChange: onFeedPlacementChange,
        onFriendRemoved: {
          shouldNavigateBack = true
        },
        onMessageTapped: {
          showProfile = false
          onMessageTapped(sharer)
        }
      )
      .presentationDetents([.medium, .large])
      .presentationDragIndicator(.visible)
    }
  }

  private var superimposeToggleLabel: Text {
    let resource: LocalizedStringResource =
      viewModel.isSuperimposing
      ? .sharingSuperimposeHideMyShifts
      : .sharingSuperimposeShowMyShifts
    let localized = String(localized: resource)

    if let attributed = try? AttributedString(
      markdown: localized,
      options: AttributedString.MarkdownParsingOptions(
        interpretedSyntax: .inlineOnlyPreservingWhitespace
      )
    ) {
      return Text(attributed)
    }

    return Text(localized)
  }

}

#Preview {
  struct PreviewWrapper: View {
    @State private var selectedTab: MainTabView.Tab = .friends
    @State private var hasSelectedSharer = false

    var body: some View {
      FriendsView(selectedTab: $selectedTab, hasSelectedSharer: $hasSelectedSharer)
        .environment(AppCoordinator.shared)
        .environment(\.userCurrency, "kr")
    }
  }

  return PreviewWrapper()
}  // swiftlint:disable:this file_length
