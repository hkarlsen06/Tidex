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
      .fixedSize(horizontal: false, vertical: true)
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

struct AIAssistantLogo: View {
  let assistant: AIAssistant
  let size: CGFloat

  var body: some View {
    // Compensate for the clear border in each logo file.
    Image(assistant.logoName)
      .resizable()
      .scaledToFit()
      .frame(width: size / assistant.logoFillFraction, height: size / assistant.logoFillFraction)
      .frame(width: size, height: size)
      .accessibilityHidden(true)
  }
}

struct AIAssistantCards<Content: View>: View {
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @ViewBuilder let content: Content

  var body: some View {
    let layout =
      dynamicTypeSize >= .xxLarge
      ? AnyLayout(VStackLayout(spacing: Spacing.sm))
      : AnyLayout(HStackLayout(spacing: Spacing.sm))
    layout { content }
      .fixedSize(horizontal: false, vertical: true)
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
  var didCopy = false

  @ScaledMetric(relativeTo: .title3) private var scaledLogoSize: CGFloat = 36
  private var logoSize: CGFloat { min(scaledLogoSize, Spacing.huge) }

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      AIAssistantLogo(assistant: assistant, size: logoSize)
      VStack(alignment: .leading, spacing: Spacing.micro) {
        Text(verbatim: assistant.name)
          .font(.tidexTitle)
          .foregroundStyle(Color.tidexTextPrimary)
          .lineLimit(1)
          .minimumScaleFactor(0.8)
        if let caption {
          Text(caption)
            .font(.tidexFootnote)
            .foregroundStyle(Color.tidexTextSecondary)
            .fixedSize(horizontal: false, vertical: true)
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
    ZStack {
      pillLabel(pillTitle, symbol: pillSystemImage)
        .opacity(didCopy ? 0 : 1)
        .accessibilityHidden(didCopy)
      if pillStyle == .secondary {
        pillLabel(.settingsConnectAICopied, symbol: "checkmark")
          .opacity(didCopy ? 1 : 0)
          .accessibilityHidden(!didCopy)
      }
    }
    .font(.tidexLabelStrong)
    .foregroundStyle(pillStyle == .primary ? Color.tidexTextOnBrand : Color.tidexBlueText)
    .padding(.horizontal, Spacing.xs)
    .padding(.vertical, Spacing.xs)
    .frame(maxWidth: .infinity, minHeight: 44)
    .background(
      pillStyle == .primary ? Color.tidexBlue : Color.tidexBlue.opacity(0.16),
      in: Self.pillShape
    )
  }

  private func pillLabel(_ title: LocalizedStringResource, symbol: String) -> some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: Spacing.xxs) {
        Text(title)
        Image(systemName: symbol)
          .imageScale(.small)
          .accessibilityHidden(true)
      }
      Text(title)
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
    }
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
    .buttonStyle(TidexPressStyle())
    .accessibilityLabel(String(localized: assistant.connectLabel))
  }
}
