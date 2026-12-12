import SwiftUI

extension TextField where Label == Text {
  init(tidexPrompt title: String, text: Binding<String>, axis: Axis = .horizontal) {
    self.init(
      title, text: text,
      prompt: Text(verbatim: title).foregroundStyle(Color.tidexTextMuted), axis: axis)
  }
}

extension SecureField where Label == Text {
  init(tidexPrompt title: String, text: Binding<String>) {
    self.init(
      title, text: text, prompt: Text(verbatim: title).foregroundStyle(Color.tidexTextMuted))
  }
}

struct SettingsFormButton: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  let title: LocalizedStringResource
  var busyTitle: LocalizedStringResource?
  let isBusy: Bool
  let isEnabled: Bool
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      label
        .multilineTextAlignment(.center)
        .font(.tidexBodyMedium)
        .foregroundStyle(isEnabled && !isBusy ? Color.tidexBlueText : Color.tidexTextMuted)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, minHeight: 44)
        .contentShape(Rectangle())
    }
    .disabled(!isEnabled || isBusy)
    .motionAnimation(.affordance, value: isBusy, reduceMotion: reduceMotion)
    .accessibilityLabel(Text(title))
    .accessibilityValue(isBusy ? Text(busyTitle ?? .commonLoading) : Text(verbatim: ""))
  }

  @ViewBuilder
  private var label: some View {
    if let busyTitle {
      ZStack {
        Text(title).opacity(isBusy ? 0 : 1)
        HStack(spacing: Spacing.xs) {
          Color.clear.frame(width: 16, height: 16)
            .overlay {
              if isBusy { ProgressView().controlSize(.small) }
            }
          Text(busyTitle)
        }
        .opacity(isBusy ? 1 : 0)
      }
    } else {
      Text(title).tidexBusyLabel(isBusy, tint: .tidexBlueText)
    }
  }
}

struct SettingsFormField: ViewModifier {
  @FocusState private var isFocused: Bool
  var hasError = false

  func body(content: Content) -> some View {
    content
      .focused($isFocused)
      .textFieldStyle(.plain)
      .font(.tidexBody)
      .foregroundStyle(Color.tidexTextPrimary)
      .padding(.horizontal, Spacing.md)
      .padding(.vertical, Spacing.sm)
      .frame(minHeight: Spacing.buttonHeight)
      .background(Color.tidexSurfacePrimary, in: .rect(cornerRadius: CornerRadius.field))
      .tidexFieldOutline(isFocused: isFocused, hasError: hasError)
      .listRowInsets(
        EdgeInsets(top: Spacing.xxs, leading: Spacing.xs, bottom: Spacing.xxs, trailing: Spacing.xs)
      )
      .listRowSeparator(.hidden)
      .listRowBackground(Color.clear)
  }
}

struct SettingsCopyFeedback: ViewModifier {
  @Binding var copyCount: Int
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  func body(content: Content) -> some View {
    content
      .motionAnimation(.affordance, value: copyCount > 0, reduceMotion: reduceMotion)
      .sensoryFeedback(.success, trigger: copyCount) { _, count in count > 0 }
      .onChange(of: copyCount) { _, count in
        if count > 0 {
          AccessibilityNotification.Announcement(String(localized: .settingsAccessibilityCopied))
            .post()
        }
      }
      .task(id: copyCount) {
        guard copyCount > 0 else { return }
        do {
          try await Task.sleep(for: .seconds(2))
          copyCount = 0
        } catch {
          return
        }
      }
      .onDisappear { copyCount = 0 }
  }
}
