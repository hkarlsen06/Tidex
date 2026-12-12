import SwiftUI

/// A Settings row that connects Tidex to an AI assistant in one tap, until the user closes it.
struct ConnectAIPromoCard: View {
  /// `UserDefaults` key that is true once the user has closed the card on this device.
  static let dismissedKey = "hasDismissedConnectAICard"

  /// The card is left out of Settings when this is empty.
  let links: [AIAssistant.ConnectLink]
  let onDismiss: () -> Void

  @Environment(\.openURL) private var openURL
  @ScaledMetric(relativeTo: .subheadline) private var scaledLogoSize: CGFloat = 20
  private var logoSize: CGFloat { min(scaledLogoSize, Spacing.xl) }

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      HStack(spacing: Spacing.xs) {
        Text(.settingsConnectAIHeroTitle)
          .font(.tidexTitle2)
          .foregroundStyle(Color.tidexTextPrimary)
          .fixedSize(horizontal: false, vertical: true)
          .frame(maxWidth: .infinity, alignment: .leading)
          .accessibilityAddTraits(.isHeader)
        closeButton
      }
      buttons
    }
    .padding(.vertical, Spacing.xxs)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("settings.connect-ai-card")
  }

  private var closeButton: some View {
    Button(action: onDismiss) {
      Image(systemName: "xmark")
        .font(.tidexCaptionStrong)
        .foregroundStyle(Color.tidexTextSecondary)
        .padding(Spacing.xxxs)
        .background(Color.tidexBackground, in: Circle())
        .frame(minWidth: 44, minHeight: 44)
        .contentShape(Rectangle())
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityLabel(Text(.commonDismiss))
    .accessibilityIdentifier("settings.connect-ai-card.dismiss")
  }

  private var buttons: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: Spacing.xs) {
        ForEach(links, content: button)
      }
      VStack(spacing: Spacing.xs) {
        ForEach(links, content: button)
      }
    }
    .fixedSize(horizontal: false, vertical: true)
  }

  private func button(for link: AIAssistant.ConnectLink) -> some View {
    Button {
      openURL(link.url)
    } label: {
      HStack(spacing: Spacing.xs) {
        AIAssistantLogo(assistant: link.assistant, size: logoSize)
        Text(verbatim: link.assistant.name)
          .font(.tidexLabelStrong)
          .lineLimit(1)
          .minimumScaleFactor(0.8)
        Image(systemName: "arrow.up.right")
          .font(.tidexCaptionStrong)
          .accessibilityHidden(true)
      }
      .foregroundStyle(Color.tidexBlueText)
      .padding(.horizontal, Spacing.sm)
      .padding(.vertical, Spacing.xs)
      .frame(maxWidth: .infinity, minHeight: 44)
      .background(Color.tidexBackground, in: Capsule())
      .contentShape(Capsule())
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityLabel(String(localized: link.assistant.connectLabel))
    .accessibilityIdentifier("settings.connect-ai-card.\(link.assistant.configKey)")
  }
}

#Preview {
  List {
    Section {
      ConnectAIPromoCard(
        links: AIAssistant.connectLinks(
          listings: [.chatGPT: URL(string: "https://chatgpt.com/apps/tidex")!]
        ),
        onDismiss: {}
      )
    }
    .listRowBackground(Color.tidexSurfacePrimary)
  }
  .tidexListBackground()
}
