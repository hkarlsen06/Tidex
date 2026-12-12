// swiftlint:disable:next blanket_disable_command
// swiftlint:disable line_length superfluous_disable_command
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable accessibility_label_for_image accessibility_trait_for_button closure_body_length explicit_acl
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable explicit_top_level_acl explicit_type_interface file_types_order no_empty_block
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable no_magic_numbers
import SwiftUI

/// Overlay that prompts users to use the native share button instead of screenshots
/// Slides up from the bottom when a screenshot is detected in the shifts tab
struct ScreenshotSharePromptOverlay: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  let onDismiss: () -> Void
  let onUseShareButton: () -> Void

  @State private var dragOffset: CGFloat = 0
  @State private var showContent = false
  @Namespace private var glassNamespace

  var body: some View {
    GeometryReader { geometry in
      ZStack(alignment: .bottom) {
        // Dimmed background
        Color.black
          .opacity(showContent ? 0.35 : 0)
          .ignoresSafeArea()
          .onTapGesture {
            dismiss()
          }
          .accessibilityHidden(true)

        ViewThatFits(in: .vertical) {
          VStack(spacing: 0) {
            cardInformation
            cardActions
          }
          ScrollView {
            VStack(spacing: 0) {
              cardInformation
              cardActions
            }
          }
          .scrollBounceBehavior(.basedOnSize)
        }
        .frame(maxWidth: AdaptiveMaxWidth.content)
        .background(
          Color.tidexBackground
            .clipShape(RoundedRectangle(cornerRadius: CornerRadius.panel, style: .continuous))
            .shadow(color: .black.opacity(0.15), radius: 20, y: -5)
        )
        .offset(y: showContent ? dragOffset : geometry.size.height + 100)
      }
    }
    // The prompt covers the screen, so VoiceOver stays inside it and can dismiss it with the escape gesture.
    .accessibilityAddTraits(.isModal)
    .accessibilityAction(.escape) { dismiss() }
    .animation(
      reduceMotion ? nil : .spring(response: 0.4, dampingFraction: 0.85), value: showContent
    )
    .onAppear {
      showContent = true
      Haptics.play(.warning)
    }
  }

  private var cardInformation: some View {
    VStack(spacing: 0) {
      // Drag indicator
      Capsule()
        .fill(Color.tidexTextMuted.opacity(0.4))
        .frame(width: 36, height: 5)
        .padding(.top, Spacing.xsm)
        .padding(.bottom, Spacing.md)
        .frame(minWidth: 80, minHeight: 44)
        .contentShape(Rectangle())
        .gesture(cardDragGesture)
        .accessibilityHidden(true)

      // Toolbar buttons preview - showing where share button is
      toolbarPreview
        .padding(.bottom, Spacing.md)
        .accessibilityHidden(true)

      // Title
      Text(.screenshotShareTitle)
        .font(.tidexTitle2)
        .foregroundStyle(Color.tidexTextPrimary)
        .multilineTextAlignment(.center)
        .padding(.horizontal, Spacing.mlg)
        .padding(.bottom, Spacing.xs)

      // Description
      Text(.screenshotShareDescription)
        .font(.tidexBody)
        .foregroundStyle(Color.tidexTextSecondary)
        .multilineTextAlignment(.center)
        .lineLimit(nil)
        .fixedSize(horizontal: false, vertical: true)
        .padding(.horizontal, Spacing.lg)
        .padding(.bottom, Spacing.mlg)
    }
  }

  private var cardActions: some View {
    // Side-by-side buttons
    buttonLayout {
      // Dismiss button - secondary action
      Button {
        dismiss()
      } label: {
        Text(.screenshotShareDismiss)
          .font(.tidexBodyMedium)
          .tidexActionLabel()
          .background(Color.tidexSurfacePrimary)
          .foregroundStyle(Color.tidexTextPrimary)
          .clipShape(Capsule())
      }
      .buttonStyle(TidexPressStyle())

      // Use share button - primary action
      Button {
        Haptics.play(.medium)
        dismiss(then: onUseShareButton)
      } label: {
        Text(.screenshotShareUseButton)
          .font(.tidexHeadline)
          .tidexActionLabel()
          .background(Color.tidexBrandPrimary)
          .foregroundStyle(Color.tidexTextOnBrand)
          .clipShape(Capsule())
      }
      .buttonStyle(TidexPressStyle())
    }
    .padding(.horizontal, Spacing.md)
    .padding(.bottom, Spacing.md)
  }

  private var cardDragGesture: some Gesture {
    DragGesture()
      .onChanged { value in
        dragOffset = max(0, value.translation.height)
      }
      .onEnded { value in
        if value.translation.height > 80 || value.predictedEndTranslation.height > 200 {
          dismiss()
        } else {
          withAnimation(reduceMotion ? nil : .spring(response: 0.3, dampingFraction: 0.8)) {
            dragOffset = 0
          }
        }
      }
  }

  /// The two buttons stack at accessibility text sizes so each label keeps the full width.
  private var buttonLayout: AnyLayout {
    dynamicTypeSize.isAccessibilitySize
      ? AnyLayout(VStackLayout(spacing: Spacing.sm))
      : AnyLayout(HStackLayout(spacing: Spacing.sm))
  }

  // MARK: - Toolbar Preview

  /// Shows the toolbar buttons with emphasis on the share button
  @ViewBuilder
  private var toolbarPreview: some View {
    GlassEffectContainer(spacing: Spacing.md) {
      HStack(spacing: Spacing.md) {
        // Share button - emphasized with liquid glass
        VStack(spacing: Spacing.xxxs) {
          Image(systemName: "square.and.arrow.up")
            .font(.tidexBodyLarge)
            .foregroundStyle(Color.tidexBlueText)
            .frame(width: 48, height: 48)
            .glassEffectID("screenshotPrompt.shareButton", in: glassNamespace)
            .tidexGlass(shape: .circle, interactive: true)

          // Pointer arrow
          Image(systemName: "arrowtriangle.up.fill")
            .font(.system(size: 10))
            .foregroundStyle(Color.tidexBlueText)
        }

        // Selection button - dimmed with liquid glass
        Image(systemName: "checkmark.circle")
          .font(.tidexHeadline)
          .foregroundStyle(Color.tidexTextMuted)
          .frame(width: 40, height: 40)
          .glassEffectID("screenshotPrompt.selectionButton", in: glassNamespace)
          .tidexGlass(shape: .circle)
          .opacity(0.5)
      }
    }
  }

  private func dismiss(then action: (() -> Void)? = nil) {
    guard showContent else { return }
    withAnimation(
      reduceMotion ? nil : .spring(response: 0.4, dampingFraction: 0.85),
      completionCriteria: .removed
    ) {
      showContent = false
      dragOffset = 0
    } completion: {
      onDismiss()
      action?()
    }
  }
}

// MARK: - Preview

#Preview {
  ZStack {
    Color.tidexBackground.ignoresSafeArea()

    ScreenshotSharePromptOverlay(
      onDismiss: {},
      onUseShareButton: {}
    )
  }
}
