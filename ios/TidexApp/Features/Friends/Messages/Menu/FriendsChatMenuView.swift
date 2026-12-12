import SwiftUI
import UIKit

/// The long-press menu: a blurred backdrop, the held row lifted out of the chat, its emoji
/// above it, and its time and actions under it, lined up with the bubble.
struct FriendsChatMenuView: View {
  @Bindable var state: FriendsChatMenuState
  @State private var contentOrigin = CGPoint.zero

  @ScaledMetric(relativeTo: .body) private var actionWidth: CGFloat = 208

  private var content: FriendsChatMenuContent { state.content }
  private var isOpen: Bool { state.isOpen }
  private var showsBelow: Bool { isOpen && !state.isSearching }
  private var grownScale: CGFloat { isOpen || state.reduceMotion ? 1 : 0.8 }

  var body: some View {
    GeometryReader { proxy in
      let layout = layout(in: proxy)
      ZStack {
        backdrop
        ScrollView {
          layout { parts }
            .background {
              // Taps between the parts land here, since the scroll view covers the backdrop.
              Button(action: backdropTapped) { Color.clear.contentShape(Rectangle()) }
                .buttonStyle(.plain)
                .accessibilityLabel(Text(.commonDismiss))
                .accessibilitySortPriority(-1)
            }
            .onGeometryChange(for: CGPoint.self) {
              // The menu fills its window from the window's origin, so global is the window's space.
              $0.frame(in: .global).origin
            } action: {
              contentOrigin = $0
            }
        }
        .scrollBounceBehavior(.basedOnSize)
      }
      .ignoresSafeArea()
    }
    .accessibilityAction(.escape) { state.choose(nil) }
  }

  /// The proxy respects the safe area, the keyboard included, and the menu covers the whole window.
  private func layout(in proxy: GeometryProxy) -> FriendsChatMenuLayout {
    let insets = proxy.safeAreaInsets
    return FriendsChatMenuLayout(
      container: CGSize(
        width: proxy.size.width + insets.leading + insets.trailing,
        height: proxy.size.height + insets.top + insets.bottom
      ),
      safeArea: insets,
      rowFrame: state.source.frame,
      closedRowFrame: state.movesRow ? state.closedRowFrame : nil,
      contentOrigin: contentOrigin,
      side: content.side,
      bubbleInset: state.bubbleInset,
      isOpen: isOpen,
      showsBelow: !state.isSearching
    )
  }

  private var backdrop: some View {
    FriendsChatMenuBlur(isOpen: isOpen)
      .overlay(Color.primary.opacity(isOpen ? 0.1 : 0))
      .accessibilityHidden(true)
  }

  @ViewBuilder
  private var parts: some View {
    if let reactions = content.reactions {
      FriendsChatMenuReactionBar(
        reactions: reactions,
        isSearching: $state.isSearching.animation(
          MotionTokens.optionalAnimation(.subtle, reduceMotion: state.reduceMotion)
        )
      ) { state.choose(.reaction($0)) }
      .scaleEffect(grownScale, anchor: anchor(vertical: .bottom))
      .opacity(isOpen ? 1 : 0)
      .allowsHitTesting(isOpen)
      .friendsChatMenuPart(.reactions)
    }
    FriendsChatMenuSnapshot(view: state.source.snapshot)
      .frame(width: state.source.frame.width, height: state.source.frame.height)
      .opacity(isOpen || state.movesRow ? 1 : 0)
      .allowsHitTesting(false)
      .accessibilityHidden(true)
      .friendsChatMenuPart(.row)
    Text(content.createdAt.formatted(.dateTime.day().month(.abbreviated).hour().minute()))
      .font(.tidexCaptionStrong)
      .monospacedDigit()
      .foregroundStyle(Color.tidexTextSecondary)
      .fixedSize(horizontal: false, vertical: true)
      .opacity(showsBelow ? 1 : 0)
      .accessibilityHidden(!showsBelow)
      .friendsChatMenuPart(.time)
    if !content.actions.isEmpty {
      actions
        .scaleEffect(grownScale, anchor: anchor(vertical: .top))
        .opacity(showsBelow ? 1 : 0)
        // Hidden while the emoji keyboard shows, they would otherwise take taps meant for the backdrop.
        .allowsHitTesting(showsBelow)
        .accessibilityHidden(!showsBelow)
        .friendsChatMenuPart(.actions)
    }
  }

  private var actions: some View {
    VStack(spacing: Spacing.xs) {
      ForEach(content.actions, id: \.self) { action in
        Button {
          state.choose(.action(action))
        } label: {
          HStack {
            Text(action.title())
              .multilineTextAlignment(.leading)
              .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: Spacing.xs)
            action.icon()
              .renderingMode(.template)
              .accessibilityHidden(true)
          }
          .foregroundStyle(action == .delete ? Color.tidexError : Color.tidexTextPrimary)
          .padding(.horizontal, Spacing.sm)
          .padding(.vertical, Spacing.xs)
          .frame(maxWidth: min(actionWidth, 300), minHeight: 44)
          .background(
            Color.tidexSurfacePrimary, in: RoundedRectangle(cornerRadius: 12, style: .continuous)
          )
          .contentShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        }
        .buttonStyle(TidexPressStyle())
      }
    }
    .fixedSize(horizontal: false, vertical: true)
  }

  private func anchor(vertical: VerticalEdge) -> UnitPoint {
    switch (content.side, vertical) {
    case (.leading, .top): .topLeading
    case (.leading, .bottom): .bottomLeading
    case (.trailing, .top): .topTrailing
    case (.trailing, .bottom): .bottomTrailing
    }
  }

  private func backdropTapped() {
    if state.isSearching {
      MotionTokens.animate(.subtle, reduceMotion: state.reduceMotion) {
        state.isSearching = false
      }
    } else {
      state.choose(nil)
    }
  }
}

/// The blur behind the menu. It grows and fades by its radius, on the menu's own animation,
/// since a material's opacity jumps instead of animating.
private struct FriendsChatMenuBlur: UIViewRepresentable {
  let isOpen: Bool

  func makeUIView(context: Context) -> UIVisualEffectView { UIVisualEffectView(effect: nil) }

  func updateUIView(_ view: UIVisualEffectView, context: Context) {
    guard (view.effect != nil) != isOpen else { return }
    let effect = isOpen ? UIBlurEffect(style: .systemUltraThinMaterial) : nil
    context.animate { view.effect = effect }
  }
}

/// The held row's picture, which the list took from the real cell. It keeps the picture's own
/// size and transform and only centers it.
private struct FriendsChatMenuSnapshot: UIViewRepresentable {
  let view: UIView

  func makeUIView(context: Context) -> Container {
    let container = Container()
    container.isUserInteractionEnabled = false
    container.addSubview(view)
    return container
  }

  func updateUIView(_ uiView: Container, context: Context) {}

  final class Container: UIView {
    override func layoutSubviews() {
      super.layoutSubviews()
      subviews.first?.center = CGPoint(x: bounds.midX, y: bounds.midY)
    }
  }
}
