import SwiftUI
import UIKit

/// Shows the long-press menu over the held row's window. It is a plain subview of that
/// window, so the app lock and call windows stay above it.
@MainActor @Observable
final class FriendsChatMenuPresenter {
  private(set) var isPresented = false
  @ObservationIgnored private var session: Session?
  /// The row the open menu is on.
  var rowID: String? { session?.state.source.rowID }

  private static let openSpring = Animation.spring(duration: 0.34, bounce: 0.18)
  private static let closeSpring = Animation.spring(duration: 0.28, bounce: 0)
  private static let crossFade = Animation.easeOut(duration: 0.2)

  /// Covers `source.window` with the menu. `onAction` and `onReact` run after the menu has
  /// closed. `bubbleInset` is how far the bubble sits in from the lifted picture's edge on
  /// `content.side`, which the emoji and actions line up with.
  func present(
    _ source: FriendsChatMenuSource,
    content: FriendsChatMenuContent,
    bubbleInset: CGFloat,
    onAction: @escaping (FriendsThreadMessageMenuAction) -> Void,
    onReact: @escaping (String) -> Void
  ) {
    dismiss(animated: false)
    guard let window = source.window else { return }
    let reduceMotion = UIAccessibility.isReduceMotionEnabled
    let state = FriendsChatMenuState(
      source: source,
      content: content,
      bubbleInset: bubbleInset,
      reduceMotion: reduceMotion
    )
    let host = UIHostingController(rootView: FriendsChatMenuView(state: state))
    host.view.backgroundColor = .clear
    host.view.frame = window.bounds
    host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    host.view.accessibilityViewIsModal = true
    let session = Session(host: host, state: state, onAction: onAction, onReact: onReact)
    state.choose = { [weak self, weak session] choice in
      guard let self, let session else { return }
      close(session, choice: choice, animated: true)
    }
    self.session = session
    isPresented = true

    window.addSubview(host.view)
    // The menu draws closed, over the row, before it opens, so the opening has a frame to
    // animate from. Opened in the same turn, it appears already open.
    DispatchQueue.main.async { [weak self, weak session] in
      guard let self, let session, self.session === session, !session.isClosing else { return }
      withAnimation(reduceMotion ? Self.crossFade : Self.openSpring) {
        state.isOpen = true
      }
      UIAccessibility.post(notification: .screenChanged, argument: host.view)
    }
  }

  /// Closes it, for example when the row disappears or the screen leaves.
  func dismiss(animated: Bool) {
    guard let session else { return }
    close(session, choice: nil, animated: animated)
  }

  private func close(_ session: Session, choice: FriendsChatMenuState.Choice?, animated: Bool) {
    guard self.session === session else { return }
    if session.choice == nil { session.choice = choice }
    guard animated else {
      finish(session)
      return
    }
    guard !session.isClosing else { return }
    session.isClosing = true
    let state = session.state
    let animation = state.reduceMotion ? Self.crossFade : Self.closeSpring
    withAnimation(animation, completionCriteria: .logicallyComplete) {
      state.closedRowFrame = state.source.currentFrame()
      state.isSearching = false
      state.isOpen = false
    } completion: { [weak self] in
      self?.finish(session)
    }
  }

  private func finish(_ session: Session) {
    guard self.session === session else { return }
    session.host.view.endEditing(true)
    session.host.view.removeFromSuperview()
    self.session = nil
    isPresented = false
    switch session.choice {
    case .action(let action): session.onAction(action)
    case .reaction(let emoji): session.onReact(emoji)
    case nil: break
    }
  }

  private final class Session {
    let host: UIHostingController<FriendsChatMenuView>
    let state: FriendsChatMenuState
    let onAction: (FriendsThreadMessageMenuAction) -> Void
    let onReact: (String) -> Void
    var choice: FriendsChatMenuState.Choice?
    var isClosing = false

    init(
      host: UIHostingController<FriendsChatMenuView>,
      state: FriendsChatMenuState,
      onAction: @escaping (FriendsThreadMessageMenuAction) -> Void,
      onReact: @escaping (String) -> Void
    ) {
      self.host = host
      self.state = state
      self.onAction = onAction
      self.onReact = onReact
    }
  }
}

/// What one open menu shows, and where it is between closed and open.
@MainActor @Observable
final class FriendsChatMenuState {
  enum Choice {
    case action(FriendsThreadMessageMenuAction)
    case reaction(String)
  }

  let source: FriendsChatMenuSource
  let content: FriendsChatMenuContent
  /// How far the bubble sits in from the row's edge on `content.side`.
  let bubbleInset: CGFloat
  /// Cross-fades instead of moving.
  let reduceMotion: Bool
  var isOpen = false
  /// The emoji keyboard is showing.
  var isSearching = false
  /// Where the row sits while closed. Nil when it is gone from the chat, so it fades out.
  var closedRowFrame: CGRect?
  /// Closes the menu, then runs the choice.
  @ObservationIgnored var choose: (Choice?) -> Void = { _ in }

  init(
    source: FriendsChatMenuSource, content: FriendsChatMenuContent, bubbleInset: CGFloat,
    reduceMotion: Bool
  ) {
    self.source = source
    self.content = content
    self.bubbleInset = bubbleInset
    self.reduceMotion = reduceMotion
    closedRowFrame = source.frame
  }

  /// The row moves between its place in the chat and its place in the menu.
  var movesRow: Bool { !reduceMotion && closedRowFrame != nil }
}
