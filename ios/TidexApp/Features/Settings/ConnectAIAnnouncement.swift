import SwiftUI

/// The one-time introduction of Connect your AI to people who had Tidex before it existed.
enum ConnectAIAnnouncement {
  enum Status: String {
    /// The person used Tidex before this feature and has not seen the introduction.
    case pending
    /// The introduction was shown, or the person installed Tidex with the feature in it.
    case done
  }

  /// `UserDefaults` key for the `Status`. It has no value until the first launch of a build
  /// that has this feature.
  static let statusKey = "whatsNew.connectAI"

  /// Decides, on the first launch of a build with this feature, whether this install gets the
  /// introduction. Later launches keep that answer. Call it before sign-in can run.
  @MainActor
  static func resolveOnLaunch(defaults: UserDefaults = .standard) {
    guard defaults.string(forKey: statusKey) == nil else { return }
    // Only an install that someone has signed in to carries this value from an older build.
    // A new install goes through onboarding and never gets the introduction.
    let isUpdate = AuthDiagnosticsReporter.shared.hasRememberedAuthenticatedUserId
    defaults.set((isUpdate ? Status.pending : .done).rawValue, forKey: statusKey)
  }
}

/// Presents the introduction over the signed-in app once.
struct ConnectAIAnnouncementPresenter: ViewModifier {
  @AppStorage(ConnectAIAnnouncement.statusKey) private var status: String?
  @State private var isPresented = false

  private var links: [AIAssistant.ConnectLink] {
    AIAssistant.connectLinks(listings: AppGate.shared.aiListings)
  }

  func body(content: Content) -> some View {
    content
      .task {
        guard status == ConnectAIAnnouncement.Status.pending.rawValue else { return }
        // The directory links come from `app-config.json`, so wait for it before showing them.
        await AppGate.shared.refresh()
        guard !Task.isCancelled, !links.isEmpty else { return }
        isPresented = true
      }
      .sheet(isPresented: $isPresented) {
        ConnectAIAnnouncementView(links: links) { isPresented = false }
          // Recorded when the sheet is on screen, so a launch that never shows it asks again.
          .onAppear { status = ConnectAIAnnouncement.Status.done.rawValue }
      }
  }
}

/// A sheet that introduces Connect your AI, with one button per assistant.
struct ConnectAIAnnouncementView: View {
  let links: [AIAssistant.ConnectLink]
  let onClose: () -> Void

  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var showsBubbles = false

  var body: some View {
    GeometryReader { geometry in
      ScrollView {
        VStack(spacing: Spacing.xl) {
          Spacer(minLength: 0)
          introduction
          Spacer(minLength: 0)
          actions
        }
        .padding(.horizontal, Spacing.lg)
        .padding(.top, Spacing.xl)
        .padding(.bottom, Spacing.md)
        .frame(maxWidth: AdaptiveMaxWidth.form)
        .frame(maxWidth: .infinity, minHeight: geometry.size.height)
      }
      .scrollBounceBehavior(.basedOnSize)
    }
    .background(TidexAppBackground())
    .presentationDetents([.large])
    .presentationDragIndicator(.visible)
    .onAppear {
      MotionTokens.animate(.emphasis, reduceMotion: reduceMotion) { showsBubbles = true }
    }
  }

  private var introduction: some View {
    VStack(spacing: Spacing.xl) {
      // At accessibility text sizes the bubbles would push the buttons off the first screen.
      if !dynamicTypeSize.isAccessibilitySize {
        ConnectAIPromptBubbles(font: .tidexBodyLarge)
          .opacity(showsBubbles ? 1 : 0)
          .offset(y: showsBubbles || reduceMotion ? 0 : Spacing.md)
          .accessibilityHidden(true)
      }
      VStack(spacing: Spacing.xs) {
        Text(.settingsConnectAIHeroTitle)
          .font(.tidexScreenTitle)
          .foregroundStyle(Color.tidexTextPrimary)
          .accessibilityAddTraits(.isHeader)
        Text(.settingsConnectAIAccessNote)
          .font(.tidexBody)
          .foregroundStyle(Color.tidexTextSecondary)
      }
      .multilineTextAlignment(.center)
    }
  }

  private var actions: some View {
    let layout =
      dynamicTypeSize.isAccessibilitySize
      ? AnyLayout(VStackLayout(spacing: Spacing.sm))
      : AnyLayout(HStackLayout(spacing: Spacing.sm))
    return VStack(spacing: Spacing.xs) {
      layout {
        ForEach(links) { link in
          AIAssistantConnectButton(assistant: link.assistant, url: link.url, onOpen: onClose)
            .accessibilityIdentifier("whats-new.connect-ai.\(link.assistant.configKey)")
        }
      }
      .fixedSize(horizontal: false, vertical: true)
      Button(action: onClose) {
        Text(.settingsConnectAIAnnouncementNotNow)
          .font(.tidexButton)
          .foregroundStyle(Color.tidexBlueText)
          .frame(maxWidth: .infinity, minHeight: Spacing.buttonHeight)
          .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityIdentifier("whats-new.connect-ai.not-now")
    }
  }
}

#Preview {
  Color.tidexBackground
    .sheet(isPresented: .constant(true)) {
      ConnectAIAnnouncementView(
        links: AIAssistant.connectLinks(
          listings: [.chatGPT: URL(string: "https://chatgpt.com/apps/tidex")!]
        ),
        onClose: {}
      )
    }
}
