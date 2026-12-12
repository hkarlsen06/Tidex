import SwiftUI

/// Screen for configuring custom supplement rules
/// Only shown for custom wage users
struct SupplementsScreen: View {
  @Bindable var data: OnboardingData
  let onContinue: () -> Void
  var onBack: (() -> Void)?  // swiftlint:disable:this explicit_acl
  var topTrailingTitle: String?
  var onTopTrailingAction: (() -> Void)?

  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var showingRuleEditor = false
  @State private var editingRule: OnboardingSupplementRule?

  private var primaryButtonTitle: LocalizedStringResource {
    data.supplementRules.isEmpty ? .onboardingSupplementsSkip : .commonContinue
  }

  var body: some View {
    ZStack {
      // Background
      Color.tidexBackground
        .ignoresSafeArea()

      VStack(spacing: 0) {
        if onBack != nil || topTrailingTitle != nil {
          SetupTopBar(onBack: onBack, title: topTrailingTitle, onTitleAction: onTopTrailingAction)
        }
        ScrollView {
          scrollContent
        }

        // Bottom action
        OnboardingButton(
          title: String(localized: primaryButtonTitle),
          action: onContinue
        )
        .setupActionBar()
      }
    }
    .sheet(isPresented: $showingRuleEditor) {
      SupplementRuleEditor(
        rule: editingRule,
        currency: data.currency,
        onSave: { savedRule in
          if let existingIndex = data.supplementRules.firstIndex(where: { $0.id == savedRule.id }) {
            data.supplementRules[existingIndex] = savedRule
          } else {
            data.supplementRules.append(savedRule)
          }
          showingRuleEditor = false
        },
        onCancel: {
          showingRuleEditor = false
        }
      )
    }
  }

  private var scrollContent: some View {
    VStack(spacing: 0) {
      Spacer()
        .frame(height: onBack != nil ? Spacing.md : Spacing.huge)

      header

      Spacer()
        .frame(height: 32)

      // Supplement rules list
      if !data.supplementRules.isEmpty {
        rulesList

        Spacer()
          .frame(height: 16)
      }

      addRuleButton

      // Info text when no rules
      if data.supplementRules.isEmpty {
        Spacer()
          .frame(height: 24)

        Text(.onboardingSupplementsHint)
          .font(.tidexSubheadline)
          .foregroundStyle(Color.tidexTextMuted)
          .multilineTextAlignment(.center)
          .padding(.horizontal, Spacing.xl)
          .adaptiveContentWidth()
      }

      Spacer()
        .frame(height: 48)
    }
  }

  private var header: some View {
    VStack(spacing: Spacing.sm) {
      Text(.onboardingSupplementsTitle)
        .font(.tidexScreenTitle)
        .foregroundStyle(Color.tidexTextPrimary)
        .multilineTextAlignment(.center)
        .accessibilityAddTraits(.isHeader)

      Text(.onboardingSupplementsSubtitle)
        .font(.tidexBody)
        .foregroundStyle(Color.tidexTextSecondary)
        .multilineTextAlignment(.center)
    }
    .padding(.horizontal, Spacing.xl)
    .adaptiveContentWidth()
  }

  private var rulesList: some View {
    VStack(spacing: Spacing.sm) {
      ForEach(data.supplementRules) { rule in
        EditableSupplementRow(
          rule: rule,
          currency: data.currency,
          onEdit: {
            Haptics.play(.light)
            editingRule = rule
            showingRuleEditor = true
          },
          onDelete: {
            Haptics.play(.medium)
            MotionTokens.animate(.feedback, reduceMotion: reduceMotion) {
              data.supplementRules.removeAll { $0.id == rule.id }
            }
          }
        )
      }
    }
    .tidexContainerMargins()
    .adaptiveContentWidth()
  }

  private var addRuleButton: some View {
    Button(action: {
      Haptics.play(.medium)
      editingRule = nil
      showingRuleEditor = true
    }) {
      HStack(spacing: Spacing.xs) {
        Image(systemName: "plus.circle.fill")
          .font(.title3)
          .accessibilityHidden(true)
        Text(.onboardingSupplementsAddRule)
          .font(.tidexBodyMedium)
          .multilineTextAlignment(.center)
      }
      .foregroundStyle(Color.tidexBlueText)
      .tidexActionLabel()
      .background(Color.tidexBlue.opacity(0.08), in: Capsule())
    }
    .buttonStyle(TidexPressStyle())
    .tidexContainerMargins()
    .adaptiveContentWidth()
  }
}

#Preview {
  SupplementsScreen(
    data: OnboardingData(),
    onContinue: {}
  )
}
