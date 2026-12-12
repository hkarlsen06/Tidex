import SwiftUI

/// "What changed?" Every checked item opens in one editor.
struct PayChangeChecklistSheet: View {
  let items: [PayChangeItem]
  let onContinue: (Set<PayChangeItem>) -> Void
  let onCancel: () -> Void

  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var checked: Set<PayChangeItem> = []
  @ScaledMetric(relativeTo: .body) private var checkWidth: CGFloat = 24

  var body: some View {
    NavigationStack {
      ScrollView {
        PaySettingsSection(title: nil) {
          ForEach(items, id: \.self) { item in
            if item != items.first {
              PaySettingsRowDivider()
                .padding(.leading, checkWidth + Spacing.sm)
            }
            row(item)
          }
        }
        .padding(.vertical, Spacing.md)
        .tidexContainerMargins()
        .adaptiveContentWidth()
      }
      .background(Color.tidexBackground)
      .safeAreaInset(edge: .bottom) { continueButton }
      .navigationTitle(String(localized: .settingsPayAddChangeQuestion))
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button(String(localized: .commonCancel), action: onCancel)
        }
      }
    }
  }

  private func row(_ item: PayChangeItem) -> some View {
    let isChecked = checked.contains(item)
    return Button {
      if isChecked { checked.remove(item) } else { checked.insert(item) }
    } label: {
      HStack(spacing: Spacing.sm) {
        Image(systemName: isChecked ? "checkmark.square.fill" : "square")
          .font(.tidexBodyLarge)
          .foregroundStyle(isChecked ? Color.tidexBlueText : Color.tidexTextSecondary)
          .frame(width: checkWidth)
          .accessibilityHidden(true)
        Text(item.title)
          .font(.tidexBody)
          .foregroundStyle(Color.tidexTextPrimary)
        Spacer(minLength: 0)
      }
      .padding(.horizontal, Spacing.md)
      .padding(.vertical, Spacing.xs)
      .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
      .contentShape(Rectangle())
    }
    .buttonStyle(TidexPressStyle())
    .sensoryFeedback(.selection, trigger: isChecked)
    .accessibilityAddTraits(isChecked ? .isSelected : [])
    .accessibilityIdentifier("pay-change.\(item.accessibilityID)")
  }

  private var continueButton: some View {
    Button {
      onContinue(checked)
    } label: {
      Text(.commonContinue)
        .font(.tidexButton)
        .foregroundStyle(Color.tidexTextOnBrand)
        .tidexActionLabel()
        .background(Color.tidexBlue, in: Capsule())
    }
    .buttonStyle(TidexPressStyle())
    .disabled(checked.isEmpty)
    .opacity(checked.isEmpty ? 0.5 : 1)
    .motionAnimation(.affordance, value: checked.isEmpty, reduceMotion: reduceMotion)
    .tidexContainerMargins()
    .padding(.vertical, Spacing.sm)
    .adaptiveContentWidth()
    .background(Color.tidexBackground)
    .accessibilityIdentifier("pay-change.continue")
  }
}
