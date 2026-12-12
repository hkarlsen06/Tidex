import SwiftUI

struct ShareOptionsSheet: View {
  var title: LocalizedStringResource = .shiftsShareTitle
  let earningsImage: UIImage?
  let hiddenEarningsImage: UIImage?

  var body: some View {
    let visible = earningsImage?.pngData()
    let hidden = hiddenEarningsImage?.pngData()

    ShareChoices(title: title) {
      if visible == nil || hidden == nil {
        ErrorBanner(message: String(localized: .shareErrorUnableToEncodeImage))
      }
      if let visible {
        shareLink(
          data: visible, systemImage: "eye", label: .shiftsShareShowEarnings)
      }
      if let hidden {
        shareLink(
          data: hidden, systemImage: "eye.slash",
          label: .shiftsShareHideEarnings)
      }
    }
  }

  private func shareLink(
    data: Data, systemImage: String, label: LocalizedStringResource
  ) -> some View {
    let image = TransferablePNGImage(data: data)
    return ShareLink(
      item: image,
      preview: SharePreview(Text(label), image: image)
    ) {
      ShareChoiceLabel(label: label, systemImage: systemImage)
    }
  }
}

struct ShareDestinationSheet: View {
  var title: LocalizedStringResource = .shiftsShareTitle
  let onShareAsImage: () -> Void
  let onShareInChat: () -> Void

  var body: some View {
    ShareChoices(title: title) {
      Button(action: onShareInChat) {
        ShareChoiceLabel(
          label: .friendsChatSendToChat, systemImage: "bubble.left.and.text.bubble.right")
      }
      Button(action: onShareAsImage) {
        ShareChoiceLabel(label: .shiftsShareAsImage, systemImage: "photo.on.rectangle")
      }
    }
  }
}

private struct ShareChoices<Content: View>: View {
  let title: LocalizedStringResource
  @ViewBuilder let content: Content

  var body: some View {
    ScrollView {
      VStack(spacing: Spacing.mlg) {
        Text(title)
          .font(.tidexHeadline)
          .foregroundStyle(Color.tidexTextPrimary)
          .multilineTextAlignment(.center)
          .accessibilityAddTraits(.isHeader)

        VStack(spacing: Spacing.sm) { content }
          .buttonStyle(TidexPressStyle())
      }
      .padding(.vertical, Spacing.mlg)
      .tidexContainerMargins()
    }
    .scrollBounceBehavior(.basedOnSize)
    .background(Color.tidexBackground)
  }
}

private struct ShareChoiceLabel: View {
  let label: LocalizedStringResource
  let systemImage: String

  var body: some View {
    HStack(spacing: Spacing.msm) {
      Image(systemName: systemImage)
        .font(.tidexTitle2)
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .foregroundStyle(Color.tidexBlueText)
        .frame(minWidth: 28)
        .accessibilityHidden(true)
      Text(label)
        .font(.tidexBodyMedium)
        .foregroundStyle(Color.tidexTextPrimary)
        .multilineTextAlignment(.leading)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
    .padding(.horizontal, Spacing.mlg)
    .padding(.vertical, Spacing.md)
    .frame(minHeight: 44)
    .tidexRowSurface(cornerRadius: CornerRadius.xl)
    .contentShape(.rect(cornerRadius: CornerRadius.xl))
  }
}
