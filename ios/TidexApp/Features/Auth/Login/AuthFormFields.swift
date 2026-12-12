import SwiftUI

struct NativeTextField: View {
  let placeholder: String
  @Binding var text: String
  var keyboardType: UIKeyboardType = .default
  var textContentType: UITextContentType?
  var capitalization: TextInputAutocapitalization = .never
  var error: String?
  var onSubmit: (() -> Void)?

  @FocusState private var isFocused: Bool

  var body: some View {
    TextField(tidexPrompt: placeholder, text: $text)
      .keyboardType(keyboardType)
      .textContentType(textContentType)
      .textInputAutocapitalization(capitalization)
      .autocorrectionDisabled()
      .focused($isFocused)
      .onSubmit { onSubmit?() }
      .modifier(AuthFieldStyle(isFocused: isFocused, error: error))
  }
}

struct NativeSecureField: View {
  let placeholder: String
  @Binding var text: String
  var error: String?
  var onSubmit: (() -> Void)?

  private enum Mode: Hashable { case secure, visible }

  @FocusState private var focusedMode: Mode?
  @State private var mode: Mode = .secure

  var body: some View {
    HStack(spacing: Spacing.xs) {
      Group {
        switch mode {
        case .secure:
          SecureField(tidexPrompt: placeholder, text: $text)
            .focused($focusedMode, equals: .secure)
        case .visible:
          TextField(tidexPrompt: placeholder, text: $text)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .focused($focusedMode, equals: .visible)
        }
      }
      .textContentType(.password)
      .onSubmit { onSubmit?() }

      visibilityToggle
    }
    .modifier(AuthFieldStyle(isFocused: focusedMode != nil, error: error))
  }

  private var visibilityToggle: some View {
    Button {
      mode = mode == .secure ? .visible : .secure
      if focusedMode != nil { focusedMode = mode }
    } label: {
      Image(systemName: mode == .secure ? "eye" : "eye.slash")
        .font(.tidexBodyMedium)
        .foregroundStyle(Color.tidexTextSecondary)
        .frame(minWidth: 44, minHeight: 44)
        .contentShape(Rectangle())
    }
    .buttonStyle(TidexPressStyle())
    .accessibilityLabel(mode == .secure ? Text(.authPasswordShow) : Text(.authPasswordHide))
    .padding(.vertical, -Spacing.sm)
    .padding(.trailing, -Spacing.xs)
  }
}

private struct AuthFieldStyle: ViewModifier {
  let isFocused: Bool
  let error: String?

  func body(content: Content) -> some View {
    VStack(alignment: .leading, spacing: Spacing.xxxs) {
      content
        .font(.tidexBody)
        .foregroundStyle(Color.tidexTextPrimary)
        .padding(.horizontal, Spacing.md)
        .padding(.vertical, Spacing.sm)
        .frame(minHeight: Spacing.buttonHeight)
        .background(Color.tidexSurfacePrimary, in: .rect(cornerRadius: CornerRadius.field))
        .tidexFieldOutline(isFocused: isFocused, hasError: error != nil)

      if let error {
        Text(error)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexError)
          .fixedSize(horizontal: false, vertical: true)
          .padding(.horizontal, Spacing.xxs)
          .announcesToVoiceOver(error)
      }
    }
  }
}
