import SwiftUI

/// Two example requests, drawn as chat bubbles that hang from opposite edges.
struct ConnectAIPromptBubbles: View {
  var font: Font = .tidexBody

  var body: some View {
    VStack(spacing: Spacing.xs) {
      bubble(.settingsConnectAIExamplePromptSchedule, edge: .leading)
      bubble(.settingsConnectAIExamplePromptAddShift, edge: .trailing)
    }
  }

  private func bubble(_ text: LocalizedStringResource, edge: HorizontalEdge) -> some View {
    let tail = CornerRadius.xxs
    let round = CornerRadius.bubble
    return Text(text)
      .font(font)
      .foregroundStyle(Color.tidexTextPrimary)
      .padding(.horizontal, Spacing.md)
      .padding(.vertical, Spacing.xsm)
      .background(
        Color.tidexSurfacePrimary,
        in: UnevenRoundedRectangle(
          topLeadingRadius: round,
          bottomLeadingRadius: edge == .leading ? tail : round,
          bottomTrailingRadius: edge == .trailing ? tail : round,
          topTrailingRadius: round
        )
      )
      .frame(maxWidth: .infinity, alignment: edge == .leading ? .leading : .trailing)
      .padding(edge == .leading ? .trailing : .leading, Spacing.xl)
  }
}

/// The label of a button for one assistant: its logo, its name and a pill that names the action.
struct AIAssistantCardLabel: View {
  enum PillStyle {
    /// The main action, filled blue.
    case primary
    /// A lesser action, tinted blue.
    case secondary
  }

  /// A capsule at one line of text that keeps its corners when the text wraps.
  static let pillShape = RoundedRectangle(cornerRadius: CornerRadius.card)

  let assistant: AIAssistant
  var caption: LocalizedStringResource?
  let pillTitle: LocalizedStringResource
  let pillSystemImage: String
  var pillStyle: PillStyle = .primary

  @ScaledMetric(relativeTo: .title3) private var scaledLogoSize: CGFloat = 36
  private var logoSize: CGFloat { min(scaledLogoSize, Spacing.huge) }

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      // The file is drawn larger than its slot when it has clear space built in, so both marks
      // show at the same size.
      Image(assistant.logoName)
        .resizable()
        .scaledToFit()
        .frame(
          width: logoSize / assistant.logoFillFraction,
          height: logoSize / assistant.logoFillFraction
        )
        .frame(width: logoSize, height: logoSize)
        .accessibilityHidden(true)
      VStack(alignment: .leading, spacing: Spacing.micro) {
        Text(verbatim: assistant.name)
          .font(.tidexTitle)
          .foregroundStyle(Color.tidexTextPrimary)
        if let caption {
          Text(caption)
            .font(.tidexFootnote)
            .foregroundStyle(Color.tidexTextSecondary)
        }
      }
      Spacer(minLength: Spacing.xxs)
      pill
    }
    .padding(Spacing.md)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .background(
      Color.tidexSurfacePrimary, in: RoundedRectangle(cornerRadius: CornerRadius.card)
    )
    .contentShape(RoundedRectangle(cornerRadius: CornerRadius.card))
  }

  private var pill: some View {
    // A long translation drops the icon before it wraps.
    ViewThatFits(in: .horizontal) {
      HStack(spacing: Spacing.xxs) {
        Text(pillTitle)
        Image(systemName: pillSystemImage)
          .imageScale(.small)
          .accessibilityHidden(true)
      }
      .lineLimit(1)
      Text(pillTitle)
        .lineLimit(1)
      Text(pillTitle)
        .multilineTextAlignment(.center)
    }
    .font(.tidexLabelStrong)
    .foregroundStyle(pillStyle == .primary ? Color.tidexTextOnBrand : Color.tidexBlueText)
    .padding(.horizontal, Spacing.xs)
    .padding(.vertical, Spacing.xxs)
    .frame(maxWidth: .infinity, minHeight: Spacing.xxl)
    .background(
      pillStyle == .primary ? Color.tidexBlue : Color.tidexBlue.opacity(0.16),
      in: Self.pillShape
    )
  }
}

/// A button that opens the page where the user connects Tidex to one assistant.
struct AIAssistantConnectButton: View {
  let assistant: AIAssistant
  let url: URL
  /// Runs after the link opens.
  var onOpen: () -> Void = {}

  @Environment(\.openURL) private var openURL

  var body: some View {
    Button {
      openURL(url)
      onOpen()
    } label: {
      AIAssistantCardLabel(
        assistant: assistant,
        pillTitle: .settingsConnectAIConnect,
        pillSystemImage: "arrow.up.right"
      )
    }
    .buttonStyle(.plain)
    .accessibilityLabel(String(localized: assistant.connectLabel))
  }
}
