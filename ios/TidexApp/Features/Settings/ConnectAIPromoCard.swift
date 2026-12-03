import SwiftUI

/// A Settings row that connects Tidex to an AI assistant in one tap, until the user closes it.
struct ConnectAIPromoCard: View {
  /// `UserDefaults` key that is true once the user has closed the card on this device.
  static let dismissedKey = "hasDismissedConnectAICard"

  /// The card is left out of Settings when this is empty.
  let links: [AIAssistant.ConnectLink]
  let onDismiss: () -> Void

  @Environment(\.openURL) private var openURL
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @ScaledMetric(relativeTo: .subheadline) private var scaledLogoSize: CGFloat = 20
  private var logoSize: CGFloat { min(scaledLogoSize, Spacing.xl) }

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      HStack(alignment: .top, spacing: Spacing.xs) {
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
        // 44pt hit area that doesn't add height to the card.
        .padding(Spacing.sm)
        .contentShape(Rectangle())
        .padding(-Spacing.sm)
    }
    .buttonStyle(SnappyButtonStyle())
    .accessibilityLabel(Text(.commonDismiss))
    .accessibilityIdentifier("settings.connect-ai-card.dismiss")
  }

  private var buttons: some View {
    let layout =
      dynamicTypeSize.isAccessibilitySize
      ? AnyLayout(VStackLayout(spacing: Spacing.xs))
      : AnyLayout(HStackLayout(spacing: Spacing.xs))
    return layout {
      ForEach(links, content: button)
    }
  }

  private func button(for link: AIAssistant.ConnectLink) -> some View {
    Button {
      openURL(link.url)
    } label: {
      HStack(spacing: Spacing.xs) {
        // The file is drawn larger than its slot when it has clear space built in, so both
        // marks show at the same size.
        Image(link.assistant.logoName)
          .resizable()
          .scaledToFit()
          .frame(
            width: logoSize / link.assistant.logoFillFraction,
            height: logoSize / link.assistant.logoFillFraction
          )
          .frame(width: logoSize, height: logoSize)
          .accessibilityHidden(true)
        Text(verbatim: link.assistant.name)
          .font(.tidexLabelStrong)
          .lineLimit(1)
        Image(systemName: "arrow.up.right")
          .font(.tidexCaptionStrong)
          .accessibilityHidden(true)
      }
      .foregroundStyle(Color.tidexBlueText)
      .padding(.horizontal, Spacing.sm)
      .frame(maxWidth: .infinity, minHeight: Spacing.xxl + Spacing.xxs)
      .background(Color.tidexBackground, in: Capsule())
      .contentShape(Capsule())
    }
    .buttonStyle(SnappyButtonStyle())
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
