import Photos
import SwiftUI
import UIKit
import os

struct FriendsThreadView: View {
  private static let bottomMessageComposerClearance: CGFloat = 14
  /// Older messages load about two screens before the list reaches its oldest row, so a fast
  /// scroll keeps going while they arrive.
  private static let olderMessagesLoadDistance: CGFloat = 1_600

  private enum AccessibilityID {
    static let unreadPill = "friends-thread.unread-pill"
  }

  private struct SelectedImageGallery: Identifiable {
    let attachmentID: String
    var id: String { attachmentID }
  }

  private struct PendingForwardAttachment: Identifiable {
    let id = UUID()
    let snapshot: FriendShiftSnapshot
  }

  private static func normalizedIdentifier(_ value: String?) -> String? {
    guard let value else { return nil }
    let normalized = value.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    return normalized.isEmpty ? nil : normalized
  }

  @Environment(\.openURL) private var openURL
  @Environment(\.dismiss) private var dismiss
  @Environment(\.isSceneCaptured) private var isSceneCaptured
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @ScaledMetric(relativeTo: .body) private var chevronIconSize: CGFloat = 17
  @ScaledMetric(relativeTo: .title2) private var emptyStateIconSize: CGFloat = 26

  private let route: FriendChatRoute
  @State private var viewModel: FriendsThreadViewModel
  @State private var composerBridge = FriendsThreadComposerBridge()
  @State private var reactionPaletteStore = FriendsChatReactionPaletteStore()
  @State private var listHandle = FriendsChatListHandle()
  @State private var menu = FriendsChatMenuPresenter()
  @State private var scrollRequest: FriendsChatScrollRequest?
  @State private var composerHeight: CGFloat = 0
  @State private var chatProjectionStore = FriendsThreadChatProjectionStore()

  @State private var pendingReportTarget: ReportTarget?
  @State private var pendingDeleteMessageId: String?
  @State private var showBlockConfirmation = false
  @State private var showSafetySupport = false
  @State private var alertState: AlertState?
  @State private var highlightedMessageId: String?
  @State private var unreadIncomingCount = 0
  @State private var showsNewMessagesPill = false
  @State private var showScreenshotBubble = false
  /// A pushed screen or another tab keeps this view alive while it is off screen.
  @State private var isOnScreen = false
  @State private var showScreenshotNotifiedIcon = false
  @State private var screenshotBellShakeTrigger = false
  @State private var showProfile = false
  @State private var isPinnedToBottom = true
  @State private var isComposerFocused = false
  @State private var isAttachmentDrawerOpen = false
  @State private var lastHandledNavigationRequestId: UUID?
  @State private var shouldScrollToNextOutgoingMessage = false
  @State private var selectedImageGallery: SelectedImageGallery?
  @State private var pendingForwardAttachment: PendingForwardAttachment?
  @State private var timestampRevealOffset: CGFloat = 0
  @State private var visibilityOwnerId = UUID()

  init(route: FriendChatRoute, viewerUserId: String) {
    self.route = route
    _viewModel = State(
      wrappedValue: FriendsThreadViewModel(route: route, viewerUserId: viewerUserId)
    )
  }

  init(viewModel: FriendsThreadViewModel) {
    self.route = viewModel.route
    _viewModel = State(wrappedValue: viewModel)
  }

  private var currentUserDisplayName: String {
    AppCoordinator.shared.userDisplayName
  }

  private var counterpartDisplayName: String {
    viewModel.thread.counterpartDisplayName ?? viewModel.route.displayName
  }

  private var counterpartAvatarUrl: String? {
    viewModel.thread.counterpartAvatarUrl ?? viewModel.route.avatarUrl
  }

  private var counterpartProfileUser: SharedUser {
    SharedUser(
      id: viewModel.route.counterpartUserId,
      email: nil,
      phone: nil,
      firstName: counterpartDisplayName,
      profilePictureUrl: counterpartAvatarUrl,
      oauthAvatarUrl: nil,
      sharedAt: "",
      showEarnings: false,
      hidden: false
    )
  }

  private struct ComposerHost: View {
    let viewModel: FriendsThreadViewModel
    let bridge: FriendsThreadComposerBridge
    let replyPreviewBuilder: (FriendMessage) -> FriendsChatReplyPreviewModel

    var body: some View {
      FriendsThreadComposerHostedView(
        configuration: FriendsThreadComposerConfiguration(
          mode: viewModel.composerMode,
          draftText: viewModel.draft,
          replyPreview: viewModel.draftReplyTarget.map(replyPreviewBuilder),
          stagedAttachments: viewModel.stagedComposerAttachments,
          isThreadReadOnly: viewModel.isThreadReadOnly,
          sendErrorMessage: viewModel.sendErrorMessage,
          composerValidationMessage: viewModel.composerValidationMessage,
          draftCharacterCount: viewModel.draftCharacterCount,
          draftCharacterLimit: viewModel.draftCharacterLimit,
          placeholder: String(localized: .friendsChatPlaceholder),
          canSendShiftSnapshots: viewModel.canSendShiftSnapshots,
          focusRequestToken: viewModel.composerFocusRequestToken
        ),
        bridge: bridge
      )
    }
  }

  private var chatProjectionInput: FriendsThreadChatProjection.Input {
    FriendsThreadChatProjection.Input(
      messages: viewModel.messages,
      viewerUserId: viewModel.viewerUserId,
      currentUserDisplayName: currentUserDisplayName,
      counterpartDisplayName: counterpartDisplayName,
      counterpartAvatarUrl: counterpartAvatarUrl,
      quotedMessagesById: viewModel.quotedMessagesById,
      counterpartLastReadMessageId: viewModel.counterpartReadState?.lastReadMessageId,
      counterpartLastReadAt: viewModel.counterpartReadState?.lastReadAt,
      showsTypingIndicator: viewModel.counterpartIsTyping,
      typingIndicatorCreatedAt: viewModel.thread.lastMessageAt ?? viewModel.thread.createdAt
    )
  }

  private var chatProjection: FriendsThreadChatProjection {
    chatProjectionStore.projection(for: chatProjectionInput)
  }

  private var highlightedPresentedMessageID: String? {
    highlightedMessageId.flatMap(presentedMessageID(for:))
  }

  private func presentedMessageID(for messageId: String) -> String? {
    viewModel.messages.first { $0.id == messageId }.map {
      FriendsThreadMessagePresentationID.make(for: $0, viewerUserId: viewModel.viewerUserId)
    }
  }

  private var shouldStickToLatest: Bool {
    FriendsThreadLiveEdgeResolver.shouldStickToLatest(
      isPinnedToBottom: isPinnedToBottom
    )
  }

  private var shouldAutoFollowLatest: Bool {
    shouldStickToLatest
  }

  private var shouldShowCounterpartShiftPreviewHeader: Bool {
    viewModel.counterpartShiftPreview != nil
      && !(isComposerFocused && isAttachmentDrawerOpen)
  }

  private var shouldShowScrollToLatestButton: Bool {
    !viewModel.messages.isEmpty && (!isPinnedToBottom || showsNewMessagesPill)
  }

  private func messageID(for presentedMessageID: String) -> String? {
    if let messageId = chatProjection.presentedMessageLookup[presentedMessageID]?.id {
      return messageId
    }

    return presentedMessageID.replacingOccurrences(of: "message:", with: "")
  }

  var body: some View {
    threadContent
      .task {
        await viewModel.loadIfNeeded()
      }
      .task(id: highlightedMessageId) {
        guard let messageId = highlightedMessageId else { return }
        do { try await Task.sleep(for: .milliseconds(1_200)) } catch { return }
        if highlightedMessageId == messageId { highlightedMessageId = nil }
      }
      .task(id: route.navigationRequestId) {
        await handleRouteNavigationIfNeeded()
      }
      .onAppear {
        isOnScreen = true
        syncComposerBridge()
        SensitiveContentPresentationState.shared.setVisibleContext(
          .friendThread(threadId: route.threadId, ownerId: visibilityOwnerId)
        )
        Task {
          await NotificationService.shared.clearDeliveredFriendChatNotifications(
            for: route.threadId
          )
        }
        Task {
          await viewModel.markVisibleMessagesReadIfNeeded()
        }
      }
      .onChange(of: viewModel.counterpartIsTyping) { _, isTyping in
        guard isOnScreen, isTyping else { return }
        AccessibilityNotification.Announcement(
          String(localized: .friendsAccessibilityTyping(firstName(from: counterpartDisplayName)))
        ).post()
      }
      .onChange(of: isPinnedToBottom) { _, newValue in
        guard newValue else { return }
        unreadIncomingCount = 0
        showsNewMessagesPill = false
        Task {
          await viewModel.markVisibleMessagesReadIfNeeded()
        }
      }
      .onChange(of: isComposerFocused) { _, newValue in
        guard newValue else { return }
        Task {
          await viewModel.markVisibleMessagesReadIfNeeded()
        }
      }
      .onChange(of: chatProjection.presentedMessageIDs) { oldValue, newValue in
        handleMessageIDsChange(from: oldValue, to: newValue)
      }
      .onChange(of: viewModel.replyScrollTargetMessageId, initial: true) { _, messageId in
        guard let rowID = messageId.flatMap(presentedMessageID(for:)) else { return }
        scrollRequest = FriendsChatScrollRequest(target: .row(rowID, animated: !reduceMotion))
      }
      .onDisappear {
        isOnScreen = false
        SensitiveContentPresentationState.shared.clearVisibleContextIfOwnedByFriendThread(
          visibilityOwnerId
        )
        Task {
          await viewModel.stopRealtime()
        }
      }
      .onReceive(NotificationCenter.default.publisher(for: .friendsThreadDidUpdate)) {
        notification in
        guard
          let threadId = Self.normalizedIdentifier(notification.userInfo?["threadId"] as? String),
          threadId == Self.normalizedIdentifier(viewModel.route.threadId)
        else {
          return
        }

        if notification.userInfo?["source"] as? String == "localRead" {
          return
        }

        Task {
          await viewModel.handleExternalThreadUpdate(shouldMarkRead: isPinnedToBottom)
        }
      }
      .onReceive(
        NotificationCenter.default.publisher(for: Notification.Name("friendsVisibilityChanged"))
      ) { _ in
        Task {
          await viewModel.refreshCounterpartShiftPreview()
        }
      }
      .onReceive(
        NotificationCenter.default.publisher(for: .friendsThreadTypingDidChange)
      ) { notification in
        guard
          let threadId = Self.normalizedIdentifier(notification.userInfo?["threadId"] as? String),
          threadId == Self.normalizedIdentifier(viewModel.route.threadId),
          let userId = notification.userInfo?["userId"] as? String,
          let isTyping = notification.userInfo?["isTyping"] as? Bool
        else {
          return
        }

        viewModel.handleCounterpartTypingChange(userId: userId, isTyping: isTyping)
      }
      .onReceive(
        NotificationCenter.default.publisher(for: UIApplication.userDidTakeScreenshotNotification)
      ) { _ in
        guard isOnScreen else { return }
        Task {
          await reportScreenshot()
        }
      }
      .onChange(of: isSceneCaptured) { wasCaptured, isCaptured in
        guard isOnScreen, isCaptured, !wasCaptured else { return }
        Task {
          await reportScreenshot()
        }
      }
      .onReceive(
        NotificationCenter.default.publisher(for: .tidexDidBecomeActive)
      ) { _ in
        guard isOnScreen else { return }
        Task {
          await viewModel.handleAppDidBecomeActive()
        }
      }
  }

  private var threadContent: some View {
    VStack(spacing: 0) {
      counterpartShiftPreviewHeader

      ZStack(alignment: .top) {
        chatView

        if viewModel.isLoadingOlderMessages, !viewModel.messages.isEmpty {
          olderMessagesLoadingState
            .padding(.top, Spacing.md)
        }

        if showScreenshotBubble {
          screenshotBubble
            .padding(.top, Spacing.md)
            .onTapGesture {
              dismissScreenshotBubble()
            }
            .accessibilityAddTraits(.isButton)
            .transition(
              .asymmetric(
                insertion: reduceMotion ? .opacity : .scale.combined(with: .opacity),
                removal: .opacity
              )
            )
        }

        if viewModel.isLoading, viewModel.messages.isEmpty {
          loadingState
        } else if viewModel.messages.isEmpty {
          emptyState
        }

      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    .background {
      TidexAppBackground()
    }
    .navigationBarTitleDisplayMode(.inline)
    .toolbarBackground(.hidden, for: .navigationBar)
    .toolbarBackground(.hidden, for: .tabBar)
    .toolbar {
      ToolbarItem(placement: .topBarTrailing) {
        actionsMenu
      }
    }
    .adaptiveToolbarTransaction()
    .confirmationDialog(
      reportDialogTitle,
      isPresented: .init(
        get: { pendingReportTarget != nil },
        set: {
          if !$0 { pendingReportTarget = nil }
        }
      ),
      titleVisibility: .visible
    ) {
      if pendingReportTarget == .user {
        reportButton(.harassmentOrBullying)
        reportButton(.spam)
        reportButton(.inappropriateProfileOrConduct)
        reportButton(.other)
      } else if pendingReportTarget?.messageId != nil {
        reportButton(.harassmentOrBullying)
        reportButton(.sexualContent)
        reportButton(.hateOrDiscriminatoryContent)
        reportButton(.violenceOrThreats)
        reportButton(.spam)
        reportButton(.other)
      }

      Button(String(localized: .commonCancel), role: .cancel) {
        pendingReportTarget = nil
      }
    }
    .confirmationDialog(
      String(localized: .friendsChatDeleteConfirmTitle),
      isPresented: .init(
        get: { pendingDeleteMessageId != nil },
        set: {
          if !$0 { pendingDeleteMessageId = nil }
        }
      ),
      titleVisibility: .visible
    ) {
      Button(String(localized: .friendsChatActionDelete), role: .destructive) {
        guard let messageId = pendingDeleteMessageId else { return }
        pendingDeleteMessageId = nil
        Task {
          await viewModel.deleteMessage(messageId: messageId)
        }
      }

      Button(String(localized: .commonCancel), role: .cancel) {
        pendingDeleteMessageId = nil
      }
    } message: {
      Text(.friendsChatDeleteConfirmMessage(firstName(from: counterpartDisplayName)))
    }
    .confirmationDialog(
      blockConfirmTitle,
      isPresented: $showBlockConfirmation,
      titleVisibility: .visible
    ) {
      Button(String(localized: .friendsChatBlockUser), role: .destructive) {
        blockUser()
      }

      Button(String(localized: .commonCancel), role: .cancel) {}
    } message: {
      Text(.friendsChatBlockConfirmMessage)
    }
    .confirmationDialog(
      String(localized: .friendsChatSafetySupport),
      isPresented: $showSafetySupport,
      titleVisibility: .visible
    ) {
      Button(String(localized: .friendsChatSupportOpenPage)) {
        openURL(APIConfiguration.supportURL, prefersInApp: true)
      }

      Button(String(localized: .friendsChatSupportEmail)) {
        if let mailURL = URL(string: "mailto:contact@tidex.no") {
          openURL(mailURL)
        }
      }

      Button(String(localized: .acceptTermsViewPrivacy)) {
        if let url = URL(
          string: "\(TermsVersion.baseURL)/\(Locale.current.urlLanguageCode)/privacy")
        {
          openURL(url, prefersInApp: true)
        }
      }

      Button(String(localized: .acceptTermsViewTerms)) {
        if let url = URL(string: "\(TermsVersion.baseURL)/\(Locale.current.urlLanguageCode)/terms")
        {
          openURL(url, prefersInApp: true)
        }
      }

      Button(String(localized: .commonCancel), role: .cancel) {}
    }
    .sheet(isPresented: $showProfile) {
      FriendProfileView(sharedUser: counterpartProfileUser)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }
    .fullScreenCover(item: $selectedImageGallery) { selection in
      if let initialAttachmentID = FriendsThreadImageGalleryResolver.initialSelectionID(
        requestedAttachmentID: selection.attachmentID,
        attachments: chatProjection.imageAttachments
      ) {
        FriendsChatImageGalleryOverlay(
          attachments: chatProjection.imageAttachments,
          initialAttachmentID: initialAttachmentID,
          onDismiss: {
            selectedImageGallery = nil
          },
          onSaveImage: { image in
            await saveImageToPhotoLibrary(image)
          }
        )
      } else {
        FriendsChatImageGalleryUnavailableOverlay {
          selectedImageGallery = nil
        }
      }
    }
    .sheet(item: $pendingForwardAttachment) { pendingAttachment in
      SendAttachmentToChatSheet(
        viewerUserId: viewModel.viewerUserId,
        buildAttachment: { recipient in
          .shiftSnapshot(
            ForwardedShiftSnapshotBuilder(
              snapshot: pendingAttachment.snapshot,
              viewerUserId: viewModel.viewerUserId
            )
            .build(for: recipient)
          )
        },
        onCompleted: { result in
          pendingForwardAttachment = nil
          AppCoordinator.shared.pendingDeepLink = .friendChat(
            threadId: result.threadId,
            messageId: nil,
            senderUserId: nil,
            typingUserId: nil,
            navigationRequestId: UUID()
          )
        }
      )
    }
    .alert(item: $alertState) { state in
      Alert(
        title: Text(state.title),
        message: state.message.map(Text.init),
        dismissButton: .default(Text(.commonDone))
      )
    }
  }

  private var chatView: some View {
    let projection = chatProjection
    return ZStack(alignment: .bottom) {
      FriendsChatList(
        sections: projection.sections(highlighting: highlightedPresentedMessageID),
        scrollRequest: scrollRequest,
        // A request during a load would return at once and leave the list waiting for a new
        // drag before it asks again.
        olderMessages: FriendsChatOlderMessages(
          hasMore: viewModel.hasMoreHistoricalMessages && !viewModel.isLoadingOlderMessages,
          triggerDistance: Self.olderMessagesLoadDistance,
          load: { await viewModel.loadOlderMessages() }
        ),
        bottomInset: composerHeight + Self.bottomMessageComposerClearance,
        handle: listHandle,
        canOpenMenu: { menuContent(forRow: $0, attachmentID: nil) != nil },
        onOpenMenu: openMenu,
        onDistanceFromNewestChange: { distance in
          let isPinned = distance <= 1
          if isPinned != isPinnedToBottom { isPinnedToBottom = isPinned }
        },
        onScrollRequestFinished: handleScrollRequestFinished,
        onVisibleRowsChanged: { rowIDs in
          let newestMessageRow = rowIDs.first { $0 != FriendsThreadChatProjection.typingRowID }
          viewModel.updateLatestVisibleMessage(messageId: newestMessageRow.flatMap(messageID(for:)))
        },
        onPulledPastNewest: focusComposerAfterPullUp,
        onTimestampRevealChanged: handleBackgroundTimestampRevealChanged,
        onTimestampRevealEnded: handleBackgroundTimestampRevealEnded,
        row: { id in chatRow(id: id, projection: projection) }
      )

      ComposerHost(
        viewModel: viewModel,
        bridge: composerBridge,
        replyPreviewBuilder: { replyPreviewModel(for: $0) }
      )
      .onGeometryChange(for: CGFloat.self, of: \.size.height) { composerHeight = $0 }
      .overlay(alignment: .top) {
        scrollToLatestOverlay
      }
    }
    // The emoji keyboard of the long-press menu leaves the chat where it is.
    .ignoresSafeArea(menu.isPresented ? .keyboard : [])
    .overlay {
      FriendsThreadNavigationGestureBridge {
        dismiss()
      }
      .allowsHitTesting(false)
    }
    .onDisappear { menu.dismiss(animated: false) }
    // A row that leaves the chat, such as a message its sender deleted, takes its menu with it.
    .onChange(
      of: menu.rowID.map { projection.rowProjectionsByPresentedMessageID[$0] == nil } ?? false
    ) { _, isGone in
      if isGone { menu.dismiss(animated: true) }
    }
  }

  private func focusComposerAfterPullUp() {
    guard !isComposerFocused else { return }
    viewModel.requestComposerFocus()
  }

  /// Sits just above the composer without taking space, so it never moves the list.
  private var scrollToLatestOverlay: some View {
    Color.clear
      .frame(height: 0)
      .overlay(alignment: .bottom) {
        if shouldShowScrollToLatestButton {
          scrollToLatestButton
            .padding(.bottom, Spacing.xs)
            .transition(
              MotionTokens.mirroredMoveTransition(edge: .bottom, reduceMotion: reduceMotion)
            )
        }
      }
      .animation(
        reduceMotion ? nil : .spring(duration: 0.28, bounce: 0.18), value: showsNewMessagesPill
      )
      .animation(
        reduceMotion ? nil : .spring(duration: 0.28, bounce: 0.18), value: isPinnedToBottom)
  }

  @ViewBuilder
  private func chatRow(id: String, projection: FriendsThreadChatProjection) -> some View {
    if id == FriendsThreadChatProjection.typingRowID {
      FriendsChatTypingRow(
        counterpartName: firstName(from: counterpartDisplayName),
        counterpartAvatarUrl: counterpartAvatarUrl,
        counterpartInitials: FriendsChatMessageGrouping.initials(from: counterpartDisplayName),
        joinsPrevious: projection.typingIndicatorJoinsPrevious
      )
    } else if let rowProjection = projection.rowProjectionsByPresentedMessageID[id] {
      messageRow(id: id, rowProjection: rowProjection, messageCount: projection.messages.count)
    }
  }

  private func messageRow(
    id: String,
    rowProjection: FriendsThreadMessageRowProjection,
    messageCount: Int
  ) -> some View {
    let message = rowProjection.message
    let senderName = rowProjection.isCurrentUser ? currentUserDisplayName : counterpartDisplayName
    let listHandle = listHandle

    return FriendsChatMessageRowContent(
      message: message,
      quotedPreview: viewModel.quotedMessage(for: message).map(replyPreviewModel(for:)),
      isCurrentUser: rowProjection.isCurrentUser,
      groupContext: rowProjection.groupContext,
      counterpartAvatarUrl: counterpartAvatarUrl,
      counterpartAvatarInitials: FriendsChatMessageGrouping.initials(
        from: counterpartDisplayName),
      isHighlighted: id == highlightedPresentedMessageID,
      senderFirstName: firstName(from: senderName),
      separatorDate: nil,
      showsSenderLabel: false,
      showsTimestamp: rowProjection.shouldShowTimestamp,
      messageStatus: rowProjection.messageStatus,
      stackingOrder: Double(messageCount - rowProjection.index),
      onRetry: unlessMenuIsOpen { retry(message) },
      onShowReactionMenu: unlessMenuIsOpen { attachmentID in
        guard message.canReact else { return }
        listHandle.openMenu(rowID: id, attachmentID: attachmentID)
      },
      onTapQuotedMessage: unlessMenuIsOpen { handleQuotedMessageTap(for: message) },
      onOpenImageAttachment: unlessMenuIsOpen { attachment in
        selectedImageGallery = SelectedImageGallery(attachmentID: attachment.id)
      },
      onImageFramesChange: { listHandle.setImageFrames($0, rowID: id) },
      onOpenShiftSnapshot: unlessMenuIsOpen { openShiftSnapshot($0) },
      onReplySwipe: FriendsThreadMessageMenuAction.canReply(to: message)
        ? unlessMenuIsOpen { viewModel.setReplyTarget(message) } : nil,
      timestampRevealOffset: $timestampRevealOffset,
      accessibilitySenderName: rowProjection.isCurrentUser
        ? String(localized: .friendsChatPreviewYou) : firstName(from: senderName),
      accessibilityActions: messageAccessibilityActions(for: message)
    )
  }

  /// A row's own action. On a device, the finger that long-pressed a row lifts after the menu
  /// has opened and still ends the row's taps, so those do nothing while the menu is open.
  private func unlessMenuIsOpen(_ action: @escaping () -> Void) -> () -> Void {
    { [menu] in
      guard !menu.isPresented else { return }
      action()
    }
  }

  private func unlessMenuIsOpen<Value>(_ action: @escaping (Value) -> Void) -> (Value) -> Void {
    { [menu] value in
      guard !menu.isPresented else { return }
      action(value)
    }
  }

  /// The long-press menu and the quick reactions as VoiceOver and Voice Control actions.
  private func messageAccessibilityActions(for message: FriendMessage)
    -> [FriendsChatAccessibilityAction]
  {
    var actions = FriendsThreadMessageMenuAction.menuItems(
      for: message, viewerUserId: viewModel.viewerUserId
    )
    .map { menuAction in
      FriendsChatAccessibilityAction(name: menuAction.title()) {
        handleMenuAction(menuAction, on: message)
      }
    }

    if message.canReact {
      for emoji in reactionPaletteStore.displayEmojis {
        actions.append(
          FriendsChatAccessibilityAction(
            name: String(localized: .friendsAccessibilityReactWith(emoji))
          ) {
            handleReactionSelection(emoji, forMessageId: message.id)
          })
      }
    }

    return actions
  }

  // MARK: - Long-press menu

  /// What the menu offers on a row, or nil when it offers nothing, so the row opens no menu.
  /// With `attachmentID`, its reactions are that image's.
  private func menuContent(forRow rowID: String, attachmentID: String?) -> FriendsChatMenuContent? {
    guard let row = chatProjection.rowProjectionsByPresentedMessageID[rowID] else { return nil }
    let message = row.message
    let actions = FriendsThreadMessageMenuAction.menuItems(
      for: message, viewerUserId: viewModel.viewerUserId)
    let reactions = message.canReact ? menuReactions(of: message, attachmentID: attachmentID) : nil
    guard !actions.isEmpty || reactions != nil else { return nil }
    return FriendsChatMenuContent(
      side: row.isCurrentUser ? .trailing : .leading,
      createdAt: message.createdAt,
      actions: actions,
      reactions: reactions
    )
  }

  private func menuReactions(of message: FriendMessage, attachmentID: String?)
    -> FriendsChatMenuContent.Reactions
  {
    let reactions =
      attachmentID.flatMap { id in message.attachments.first { $0.id == id }?.reactions }
      ?? message.reactions
    return FriendsChatMenuContent.Reactions(
      emojis: reactionPaletteStore.displayEmojis,
      current: Set(reactions.filter(\.viewerHasReacted).map(\.emoji))
    )
  }

  private func openMenu(_ source: FriendsChatMenuSource) {
    guard let content = menuContent(forRow: source.rowID, attachmentID: source.attachmentID)
    else { return }
    // By position, because a just-sent image swaps its local id for the server's.
    let attachmentIndex = source.attachmentID.flatMap { id in
      menuMessage(rowID: source.rowID)?.attachments.firstIndex { $0.id == id }
    }
    UIApplication.shared.sendAction(
      #selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
    menu.present(
      source,
      content: content,
      bubbleInset: source.attachmentID == nil
        ? FriendsChatMessageRowContent.bubbleInset(isCurrentUser: content.side == .trailing) : 0,
      // The row's message as it is when the choice lands: it may have been sent, edited or
      // deleted while the menu was open.
      onAction: { action in
        guard let message = menuMessage(rowID: source.rowID) else { return }
        handleMenuAction(action, on: message)
      },
      onReact: { emoji in
        guard let message = menuMessage(rowID: source.rowID) else { return }
        let attachmentID = attachmentIndex.flatMap {
          message.attachments.indices.contains($0) ? message.attachments[$0].id : nil
        }
        handleReactionSelection(emoji, forMessageId: message.id, attachmentId: attachmentID)
      }
    )
  }

  private func menuMessage(rowID: String) -> FriendMessage? {
    chatProjection.rowProjectionsByPresentedMessageID[rowID]?.message
  }

  private func retry(_ message: FriendMessage) {
    Task {
      await viewModel.retryMessage(messageId: message.id)
    }
  }

  private func handleBackgroundTimestampRevealChanged(_ value: FriendsChatReplyDragValue) {
    guard
      let newOffset = FriendsChatTimestampRevealResolver.clampedRevealOffset(
        horizontal: value.translation.width,
        vertical: value.translation.height
      )
    else {
      return
    }

    withAnimation(MotionTokens.dragSpring(tracking: true, reduceMotion: reduceMotion)) {
      timestampRevealOffset = MotionTokens.revealOffset(
        newOffset, threshold: FriendsChatTimestampRevealResolver.minimumDistance,
        width: FriendsChatTimestampRevealResolver.revealWidth)
    }
  }

  private func handleBackgroundTimestampRevealEnded(_ value: FriendsChatReplyDragValue) {
    handleBackgroundTimestampRevealChanged(value)

    guard timestampRevealOffset != 0 else { return }
    withAnimation(MotionTokens.dragSpring(tracking: false, reduceMotion: reduceMotion)) {
      timestampRevealOffset = 0
    }
  }

  @ViewBuilder
  private var counterpartShiftPreviewHeader: some View {
    if shouldShowCounterpartShiftPreviewHeader,
      let counterpartShiftPreview = viewModel.counterpartShiftPreview
    {
      Button {
        openCounterpartShiftPreview(preview: counterpartShiftPreview)
      } label: {
        CompactFriendShiftPreviewHeader(
          preview: counterpartShiftPreview, friendName: counterpartProfileUser.firstNameOnly
        )
        .frame(maxWidth: .infinity)
        .contentShape(Rectangle())
      }
      .buttonStyle(TidexPressStyle())
      .tidexContainerMargins()
      .padding(.top, Spacing.xxs)
      .padding(.bottom, Spacing.xxs)
      .frame(maxWidth: .infinity)
    }
  }

  private var loadingState: some View {
    VStack(spacing: Spacing.sm) {
      ProgressView().accessibilityHidden(true)
      Text(.friendsChatLoading)
        .font(.tidexSubheadline)
        .foregroundStyle(Color.tidexTextMuted)
    }
    .multilineTextAlignment(.center)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .center)
    .padding(.horizontal, Spacing.lg)
  }

  private var emptyState: some View {
    VStack(spacing: Spacing.sm) {
      Image(systemName: "message")
        .font(.system(size: emptyStateIconSize, weight: .semibold))
        .foregroundStyle(Color.tidexBlueText)
        .accessibilityHidden(true)
        .padding(14)
        .background(
          Circle()
            .fill(Color.tidexBlue.opacity(0.12))
        )

      Text(.friendsChatEmptyTitle)
        .font(.tidexHeadline)
        .foregroundStyle(Color.tidexTextPrimary)
        .accessibilityAddTraits(.isHeader)

      Text(String(localized: .friendsChatEmptyDescription(viewModel.route.displayName)))
        .font(.tidexSubheadline)
        .foregroundStyle(Color.tidexTextSecondary)
    }
    .multilineTextAlignment(.center)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .center)
    .padding(.horizontal, Spacing.lg)
  }

  private var olderMessagesLoadingState: some View {
    HStack(spacing: Spacing.xs) {
      ProgressView()
        .controlSize(.small)
        .accessibilityHidden(true)

      Text(.friendsChatLoading)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextSecondary)
        .multilineTextAlignment(.center)
    }
    .padding(.horizontal, Spacing.md)
    .padding(.vertical, Spacing.xs)
    .background(Color.tidexSurfacePrimary, in: Capsule())
    .overlay { Capsule().strokeBorder(Color.tidexSeparator) }
    .tidexContainerMargins()
    .allowsHitTesting(false)
  }

  private var screenshotBubble: some View {
    ScreenshotNotificationBubble(
      notifiedName: firstName(from: counterpartDisplayName),
      showNotifiedIcon: showScreenshotNotifiedIcon,
      bellShakeTrigger: screenshotBellShakeTrigger
    )
  }

  private var scrollToLatestButton: some View {
    Button {
      unreadIncomingCount = 0
      showsNewMessagesPill = false
      isPinnedToBottom = true
      Haptics.play(.light)
      requestScrollToBottom()
    } label: {
      HStack(spacing: Spacing.xs) {
        Image(systemName: "chevron.down")
          .font(.system(size: chevronIconSize, weight: .semibold))
          .frame(width: chevronIconSize + 3, height: chevronIconSize + 3)
          .accessibilityLabel(Text(.friendsChatScrollToLatest))

        if showsNewMessagesPill {
          Text(.friendsChatNewMessages)
            .font(.tidexFootnoteMedium)
            .transition(
              reduceMotion
                ? .opacity : .opacity.combined(with: .scale(scale: 0.95, anchor: .trailing))
            )

          if unreadIncomingCount > 0 {
            Text("\(min(unreadIncomingCount, 99))")
              .font(.tidexMicro.weight(.semibold))
              .monospacedDigit()
              .accessibilityLabel(Text(.friendsAccessibilityUnreadCount(unreadIncomingCount)))
              .foregroundStyle(Color.tidexTextOnBrand)
              .padding(.horizontal, 6)
              .padding(.vertical, 3)
              .background(Capsule().fill(Color.tidexBrandPrimary))
              .transition(reduceMotion ? .opacity : .opacity.combined(with: .scale(scale: 0.9)))
          }
        }
      }
      .foregroundStyle(Color.tidexTextPrimary)
      .frame(minWidth: showsNewMessagesPill ? 0 : 44, minHeight: 44)
      .padding(.horizontal, showsNewMessagesPill ? Spacing.md : 0)
      .padding(.vertical, showsNewMessagesPill ? Spacing.sm : 0)
      .tidexGlass(shape: .capsule, tint: .tidexBlue.opacity(0.12), interactive: true)
    }
    .buttonStyle(.plain)
    .animation(
      reduceMotion ? nil : .spring(duration: 0.28, bounce: 0.18), value: showsNewMessagesPill
    )
    .accessibilityIdentifier(AccessibilityID.unreadPill)
  }

  private var actionsMenu: some View {
    Menu {
      Button(String(localized: .profileTitle)) {
        showProfile = true
      }

      Button(String(localized: .friendsChatReportUser)) {
        pendingReportTarget = .user
      }

      Button(String(localized: .friendsChatSafetySupport)) {
        showSafetySupport = true
      }

      Button(String(localized: .friendsChatBlockUser), role: .destructive) {
        showBlockConfirmation = true
      }
    } label: {
      UserMenuButton(
        displayName: counterpartDisplayName,
        avatarUrl: counterpartAvatarUrl,
        interactive: false
      )
      .fixedSize(horizontal: true, vertical: false)
    }
  }

  private var reportDialogTitle: String {
    guard let pendingReportTarget else {
      return String(localized: .friendsChatReportUser)
    }

    return pendingReportTarget == .user
      ? String(localized: .friendsChatReportUser)
      : String(localized: .friendsChatReportMessage)
  }

  private var blockConfirmTitle: String {
    String(localized: .friendsChatBlockConfirmTitle)
      .replacingOccurrences(of: "{name}", with: viewModel.route.displayName)
  }

  private var reportReasons: [FriendAbuseReportReason] {
    switch pendingReportTarget {
    case .user:
      return [.harassmentOrBullying, .spam, .inappropriateProfileOrConduct, .other]

    case .message:
      return [
        .harassmentOrBullying,
        .sexualContent,
        .hateOrDiscriminatoryContent,
        .violenceOrThreats,
        .spam,
        .other,
      ]

    case .none:
      return []
    }
  }

  private func reportButton(_ reason: FriendAbuseReportReason) -> some View {
    Button(reason.localizedTitle) {
      submitReport(reason: reason)
    }
  }

  private func syncComposerBridge() {
    composerBridge.onDraftChanged = { draft in
      guard viewModel.draft != draft else { return }
      viewModel.draft = draft
      Task {
        await viewModel.handleDraftChanged(to: draft)
      }
    }
    composerBridge.stagedAttachmentsProvider = {
      viewModel.stagedComposerAttachments
    }
    composerBridge.onStagedAttachmentsChanged = { attachments in
      guard viewModel.stagedComposerAttachments != attachments else { return }
      viewModel.stagedComposerAttachments = attachments
      Task {
        await viewModel.setComposerAttachments(attachments)
      }
    }
    composerBridge.onPrepareShiftSnapshotAttachment = { shift in
      await viewModel.prepareShiftSnapshotAttachment(for: shift)
    }
    composerBridge.onCancelMode = {
      Task {
        await viewModel.cancelComposerMode()
      }
    }
    composerBridge.onSend = { content in
      await MainActor.run {
        shouldScrollToNextOutgoingMessage = true
      }

      let didSend = await viewModel.sendMessage(content: content)

      await MainActor.run {
        if didSend {
          unreadIncomingCount = 0
          showsNewMessagesPill = false
        } else {
          shouldScrollToNextOutgoingMessage = false
        }
      }

      return didSend
    }
    composerBridge.onSaveEdit = { content in
      await viewModel.sendMessage(content: content)
    }
    composerBridge.onFocusChanged = { isFocused in
      guard isComposerFocused != isFocused else { return }
      isComposerFocused = isFocused
    }
    composerBridge.onAttachmentDrawerOpenChanged = { isOpen in
      guard isAttachmentDrawerOpen != isOpen else { return }
      isAttachmentDrawerOpen = isOpen
    }
  }

  private func handleMenuAction(
    _ action: FriendsThreadMessageMenuAction, on friendMessage: FriendMessage
  ) {
    switch action {
    case .reply:
      viewModel.setReplyTarget(friendMessage)

    case .copy:
      UIPasteboard.general.string = friendMessage.body

    case .edit:
      Task {
        await viewModel.startEditing(friendMessage)
      }

    case .forward:
      guard let shiftSnapshot = friendMessage.shiftSnapshot else { return }
      pendingForwardAttachment = PendingForwardAttachment(
        snapshot: shiftSnapshot
      )

    case .delete:
      // Deleting removes the message for both people, so confirm first.
      pendingDeleteMessageId = friendMessage.id

    case .report:
      pendingReportTarget = .message(messageId: friendMessage.id)
    }
  }

  private func handleMessageIDsChange(from oldValue: [String], to newValue: [String]) {
    let change = FriendsThreadMessageListChangeResolver.resolve(
      oldMessageIDs: oldValue,
      newMessageIDs: newValue,
      lastMessageSenderId: viewModel.messages.last?.senderUserId,
      viewerUserId: viewModel.viewerUserId
    )

    switch change {
    case .none, .prependedHistory:
      return

    case .appendedOutgoing:
      unreadIncomingCount = 0
      showsNewMessagesPill = false
      if FriendsThreadOutgoingAppendScrollResolver.scrollTarget(
        change: change,
        shouldScrollToNextOutgoingMessage: shouldScrollToNextOutgoingMessage,
        newMessageIDs: newValue
      ) != nil {
        shouldScrollToNextOutgoingMessage = false
        requestScrollToBottom()
      }
      return

    case .appendedIncoming:
      if isOnScreen { announceLatestIncomingMessage() }
    }

    let newIDs = Set(newValue).subtracting(oldValue)
    let appendOutcome = FriendsThreadIncomingAppendResolver.resolve(
      previousMessageCount: oldValue.count,
      unreadIncomingCount: unreadIncomingCount,
      newIncomingCount: viewModel.messages.count {
        $0.senderUserId != viewModel.viewerUserId
          && newIDs.contains(
            FriendsThreadMessagePresentationID.make(for: $0, viewerUserId: viewModel.viewerUserId))
      },
      isIncoming: true,
      isPinnedToBottom: shouldAutoFollowLatest
    )
    unreadIncomingCount = appendOutcome.unreadIncomingCount
    showsNewMessagesPill = appendOutcome.showsNewMessagesPill

    if appendOutcome.shouldPlayFeedback {
      if isOnScreen { Haptics.play(.light) }
      return
    }

    guard shouldAutoFollowLatest else { return }

    Task {
      await viewModel.markVisibleMessagesReadIfNeeded()
    }
  }

  /// Reads a new message aloud, since VoiceOver focus stays where the user left it.
  private func announceLatestIncomingMessage() {
    guard let latest = viewModel.messages.last, latest.senderUserId != viewModel.viewerUserId
    else {
      return
    }

    let header = String(
      localized: .friendsAccessibilityNewMessage(firstName(from: counterpartDisplayName)))
    AccessibilityNotification.Announcement(
      FriendsChatMessageAccessibility.join([header, latest.previewText])
    ).post()
  }

  private func requestScrollToBottom() {
    scrollRequest = FriendsChatScrollRequest(target: .newest)
  }

  private func openCounterpartShiftPreview(preview: SharerShiftPreview) {
    guard let deepLink = FriendsThreadCounterpartPreviewNavigationResolver.deepLink(for: preview)
    else {
      return
    }

    AppCoordinator.shared.pendingDeepLink = deepLink
  }

  private func openShiftSnapshot(_ snapshot: FriendShiftSnapshot) {
    let cachedFriends = SharedShiftsRepository.shared.getCachedFriends(
      for: viewModel.viewerUserId,
      includeHidden: true
    )
    guard
      let deepLink = FriendsThreadShiftSnapshotNavigationResolver.deepLink(
        for: snapshot,
        viewerUserId: viewModel.viewerUserId,
        cachedFriends: cachedFriends
      )
    else {
      return
    }

    AppCoordinator.shared.pendingDeepLink = deepLink
  }

  private func handleReactionSelection(
    _ emoji: String,
    forMessageId messageId: String,
    attachmentId: String? = nil
  ) {
    reactionPaletteStore.recordSelection(emoji)

    Task {
      await viewModel.toggleReaction(messageId: messageId, emoji: emoji, attachmentId: attachmentId)
    }
  }

  private func handleQuotedMessageTap(for message: FriendMessage) {
    Task {
      await viewModel.scrollToReplyTarget(for: message)
    }
  }

  private func handleScrollRequestFinished(_ request: FriendsChatScrollRequest) {
    switch request.target {
    case .row(let rowID, _):
      // A jump finishes only its own target. One that a newer scroll replaced still clears it, so
      // the same quote can jump again, but highlights nothing.
      guard let messageId = viewModel.replyScrollTargetMessageId,
        presentedMessageID(for: messageId) == rowID
      else { return }
      if request.id == scrollRequest?.id { flashHighlightedMessage(messageId) }
      viewModel.consumeReplyScrollTarget()

    case .newest:
      isPinnedToBottom = true
      unreadIncomingCount = 0
      showsNewMessagesPill = false
    }
  }

  private func replyPreviewModel(for message: FriendMessage) -> FriendsChatReplyPreviewModel {
    FriendsChatReplyPreviewModel(
      senderName: message.senderUserId == viewModel.viewerUserId
        ? firstName(from: currentUserDisplayName)
        : firstName(from: counterpartDisplayName),
      message: message
    )
  }

  private func firstName(from displayName: String) -> String {
    let trimmed = displayName.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty else { return "?" }
    return trimmed.components(separatedBy: .whitespacesAndNewlines).first ?? trimmed
  }

  private func flashHighlightedMessage(_ messageId: String) {
    highlightedMessageId = messageId
  }

  private func submitReport(reason: FriendAbuseReportReason) {
    guard let pendingReportTarget else { return }

    Task {
      do {
        try await viewModel.submitReport(messageId: pendingReportTarget.messageId, reason: reason)
        self.pendingReportTarget = nil
        alertState = AlertState(title: String(localized: .friendsChatReportSubmitted))
      } catch {
        self.pendingReportTarget = nil
        Logger(subsystem: "com.tidex.app", category: "FriendsThreadView")
          .error("Failed to report message: \(error.localizedDescription, privacy: .private)")
        guard let message = ErrorTranslations.translate(error) else { return }
        alertState = AlertState(
          title: String(localized: .friendsChatReportFailed), message: message
        )
      }
    }
  }

  private func blockUser() {
    Task {
      do {
        try await viewModel.blockCounterpart()
        showBlockConfirmation = false
      } catch {
        showBlockConfirmation = false
        Logger(subsystem: "com.tidex.app", category: "FriendsThreadView")
          .error("Failed to block user: \(error.localizedDescription, privacy: .private)")
        guard let message = ErrorTranslations.translate(error) else { return }
        alertState = AlertState(
          title: String(localized: .friendsChatBlockUser), message: message
        )
      }
    }
  }

  private func reportScreenshot() async {
    // Debug builds ignore screenshots so development screenshots don't notify counterparts
    #if DEBUG
      return
    #else
      showScreenshotNotifiedIcon = false

      withAnimation(reduceMotion ? nil : .spring(response: 0.3, dampingFraction: 0.7)) {
        showScreenshotBubble = true
      }

      do {
        try await ScreenshotNotificationService.shared.reportChatScreenshot(
          threadId: viewModel.route.threadId
        )
        withAnimation(reduceMotion ? nil : .spring(response: 0.4, dampingFraction: 0.6)) {
          showScreenshotNotifiedIcon = true
        }
        Haptics.play(.success)
        do { try await Task.sleep(for: .seconds(0.3)) } catch { return }
        if !reduceMotion {
          screenshotBellShakeTrigger.toggle()
        }
      } catch {
        // Keep the bubble visible, but don't interrupt chat on notification failure.
      }
    #endif
  }

  private func dismissScreenshotBubble() {
    withAnimation(
      MotionTokens.optionalAnimation(.feedback, reduceMotion: reduceMotion),
      completionCriteria: .removed
    ) {
      showScreenshotBubble = false
    } completion: {
      guard !showScreenshotBubble else { return }
      showScreenshotNotifiedIcon = false
      screenshotBellShakeTrigger = false
    }
  }

  @MainActor
  private func saveImageToPhotoLibrary(_ image: UIImage) async -> Bool {
    do {
      try await FriendsChatPhotoLibrarySaver.save(image: image)
      Haptics.play(.success)
      return true
    } catch let error as FriendsChatPhotoLibrarySaveError {
      Haptics.play(.error)
      alertState = AlertState(
        title: String(localized: .commonError),
        message: error.errorDescription
      )
      return false
    } catch {
      Haptics.play(.error)
      alertState = AlertState(
        title: String(localized: .commonError),
        message: String(localized: .friendsChatImageSaveFailed)
      )
      return false
    }
  }

  private struct AlertState: Identifiable {
    let id = UUID()
    let title: String
    var message: String?
  }

  private enum FriendsChatPhotoLibrarySaveError: LocalizedError {
    case permissionDenied
    case saveFailed

    var errorDescription: String? {
      switch self {
      case .permissionDenied:
        return String(localized: .friendsChatImageSavePermissionDenied)

      case .saveFailed:
        return String(localized: .friendsChatImageSaveFailed)
      }
    }
  }

  private enum FriendsChatPhotoLibrarySaver {
    static func save(image: UIImage) async throws {
      try await ensureWriteAccess()

      try await withCheckedThrowingContinuation {
        (continuation: CheckedContinuation<Void, Error>) in
        PHPhotoLibrary.shared().performChanges({
          PHAssetChangeRequest.creationRequestForAsset(from: image)
        }) { success, error in
          if let error {
            continuation.resume(throwing: error)
            return
          }

          if success {
            continuation.resume(returning: ())
          } else {
            continuation.resume(throwing: FriendsChatPhotoLibrarySaveError.saveFailed)
          }
        }
      }
    }

    private static func ensureWriteAccess() async throws {
      let status = PHPhotoLibrary.authorizationStatus(for: .addOnly)
      switch status {
      case .authorized, .limited:
        return

      case .notDetermined:
        let requestedStatus = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
        guard requestedStatus == .authorized || requestedStatus == .limited else {
          throw FriendsChatPhotoLibrarySaveError.permissionDenied
        }

      case .denied, .restricted:
        throw FriendsChatPhotoLibrarySaveError.permissionDenied

      @unknown default:
        throw FriendsChatPhotoLibrarySaveError.saveFailed
      }
    }
  }

  private enum ReportTarget: Equatable {
    case user
    case message(messageId: String)

    var messageId: String? {
      switch self {
      case .user:
        return nil

      case .message(let messageId):
        return messageId
      }
    }
  }

  private func handleRouteNavigationIfNeeded() async {
    guard let navigationRequestId = route.navigationRequestId,
      lastHandledNavigationRequestId != navigationRequestId
    else {
      return
    }

    lastHandledNavigationRequestId = navigationRequestId
    await viewModel.handleNotificationOpen(
      targetMessageId: route.initialMessageId,
      notificationTypingUserId: route.notificationTypingUserId,
      forceRefresh: false
    )
  }
}

private struct FriendsChatTypingRow: View {
  private static let avatarSize = AvatarView.Size.small
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var dotScales: [Bool] = [false, false, false]

  let counterpartName: String
  let counterpartAvatarUrl: String?
  let counterpartInitials: String
  let joinsPrevious: Bool

  var body: some View {
    let groupContext = FriendsChatMessageGroupContext(
      position: joinsPrevious ? .trailing : .standalone,
      isCurrentUser: false
    )

    return ChatMessageRow(
      isCurrentUser: false,
      minSpacer: Spacing.xxxl,
      spacing: Spacing.xxs,
      horizontalInset: Spacing.sm
    ) {
      HStack(alignment: .top, spacing: Spacing.xs) {
        if groupContext.showsAvatar {
          AvatarView(
            url: counterpartAvatarUrl,
            initials: counterpartInitials,
            size: Self.avatarSize
          )
          .padding(.top, 2)
        } else {
          Color.clear
            .frame(width: Self.avatarSize, height: Self.avatarSize)
        }

        FriendsChatReactionAnchoredBubbleCard(
          isCurrentUser: false,
          groupContext: groupContext
        ) {
          HStack(spacing: 5) {
            ForEach(0..<3, id: \.self) { index in
              Circle()
                .fill(Color.tidexTextMuted)
                .frame(width: 7, height: 7)
                .scaleEffect(reduceMotion || dotScales[index] ? 1.0 : 0.5)
                .opacity(reduceMotion || dotScales[index] ? 1.0 : 0.4)
            }
          }
          .padding(.vertical, Spacing.xxxs)
          .onAppear {
            guard !reduceMotion else { return }
            for index in 0..<3 {
              withAnimation(
                .easeInOut(duration: 0.5)
                  .repeatForever(autoreverses: true)
                  .delay(Double(index) * 0.15)
              ) {
                dotScales[index] = true
              }
            }
          }
        } reaction: {
          EmptyView()
        }
      }
    }
    .padding(.top, Spacing.xxs)
    .padding(.bottom, Spacing.xs)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text(.friendsAccessibilityTyping(counterpartName)))
  }
}

@MainActor
@Observable
final class FriendsChatReactionPaletteStore {
  private enum Constants {
    static let defaults = ["❤️", "👍", "😂", "🔥", "😮", "😢"]
    static let maxVisible = 5
    static let maxRecents = 12
    static let recentsKey = "friends.chat.reaction.recents"
  }

  private(set) var displayEmojis: [String] = Constants.defaults

  private let userDefaults: UserDefaults
  @ObservationIgnored private var recentEmojis: [String] = []

  init(userDefaults: UserDefaults = .standard) {
    self.userDefaults = userDefaults
    load()
  }

  func recordSelection(_ emoji: String) {
    guard let normalizedEmoji = Self.normalizedEmoji(from: emoji) else { return }

    recentEmojis.removeAll { $0 == normalizedEmoji }
    recentEmojis.insert(normalizedEmoji, at: 0)

    if recentEmojis.count > Constants.maxRecents {
      recentEmojis = Array(recentEmojis.prefix(Constants.maxRecents))
    }

    persist()
    rebuildDisplayEmojis()
  }

  static func normalizedEmoji(from rawValue: String) -> String? {
    let trimmed = rawValue.trimmingCharacters(in: .whitespacesAndNewlines)
    guard let firstCharacter = trimmed.first, firstCharacter.tidexIsEmojiLike else { return nil }
    return String(firstCharacter)
  }

  private func load() {
    recentEmojis =
      (userDefaults.stringArray(forKey: Constants.recentsKey) ?? [])
      .compactMap(Self.normalizedEmoji(from:))
    rebuildDisplayEmojis()
  }

  private func persist() {
    userDefaults.set(recentEmojis, forKey: Constants.recentsKey)
  }

  private func rebuildDisplayEmojis() {
    let recentSlice = Array(recentEmojis.prefix(Constants.maxVisible))
    let fallback = Constants.defaults.filter { !recentSlice.contains($0) }
    displayEmojis = Array((recentSlice + fallback).prefix(Constants.maxVisible))
  }
}

struct FriendsThreadDateSeparator: View {
  let date: Date

  @Environment(\.dynamicTypeSize) private var dynamicTypeSize

  var body: some View {
    HStack(spacing: Spacing.sm) {
      Rectangle()
        .fill(Color.tidexSeparator)
        .frame(height: 1)

      Text(separatorText)
        .font(.tidexMicro)
        .foregroundStyle(Color.tidexTextMuted)
        .fixedSize(horizontal: !dynamicTypeSize.isAccessibilitySize, vertical: true)
        .multilineTextAlignment(.center)
        .accessibilityAddTraits(.isHeader)

      Rectangle()
        .fill(Color.tidexSeparator)
        .frame(height: 1)
    }
    .frame(maxWidth: .infinity)
    .padding(.horizontal, Spacing.md)
    .padding(.vertical, Spacing.xs)
  }

  private var separatorText: String {
    let calendar = Calendar.gregorianCurrent
    if calendar.isDateInToday(date) {
      return String(localized: .commonToday)
    }
    if calendar.isDateInYesterday(date) {
      return String(localized: .commonYesterday)
    }

    if calendar.isDate(date, equalTo: Date(), toGranularity: .year) {
      return date.formatted(
        .dateTime
          .weekday(.wide)
          .day()
          .month(.wide)
      )
    }

    return date.formatted(
      .dateTime
        .weekday(.wide)
        .day()
        .month(.wide)
        .year()
    )
  }
}

extension Character {
  fileprivate var tidexIsEmojiLike: Bool {
    unicodeScalars.contains { scalar in
      scalar.properties.isEmojiPresentation
        || scalar.properties.generalCategory == .otherSymbol
    }
  }
}

extension FriendAbuseReportReason {
  fileprivate var localizedTitle: String {
    switch self {
    case .harassmentOrBullying:
      return String(localized: .friendsChatReasonHarassment)

    case .sexualContent:
      return String(localized: .friendsChatReasonSexual)

    case .hateOrDiscriminatoryContent:
      return String(localized: .friendsChatReasonHate)

    case .violenceOrThreats:
      return String(localized: .friendsChatReasonViolence)

    case .spam:
      return String(localized: .friendsChatReasonSpam)

    case .inappropriateProfileOrConduct:
      return String(localized: .friendsChatReasonInappropriateProfile)

    case .other:
      return String(localized: .friendsChatReasonOther)
    }
  }
}
