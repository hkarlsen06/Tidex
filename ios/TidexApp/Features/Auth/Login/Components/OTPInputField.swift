import SwiftUI

private struct DigitBox: View {
  let digit: String?
  let isCurrentPosition: Bool
  let hasError: Bool
  let cursorVisible: Bool

  @ScaledMetric(relativeTo: .title2) private var boxWidth: CGFloat = 48
  @ScaledMetric(relativeTo: .title2) private var boxHeight: CGFloat = 56

  var body: some View {
    RoundedRectangle(cornerRadius: CornerRadius.field, style: .continuous)
      .fill(Color.tidexSurfacePrimary)
      .frame(height: min(boxHeight, 112))
      .frame(minWidth: 0, maxWidth: min(boxWidth, 96))
      .tidexFieldOutline(isFocused: isCurrentPosition, hasError: hasError)
      .overlay {
        if let digit {
          Text(digit)
            .font(.tidexMonoTitle)
            .foregroundStyle(Color.tidexTextPrimary)
        } else if isCurrentPosition, cursorVisible {
          Capsule()
            .fill(Color.tidexBlueText)
            .frame(width: Spacing.micro, height: Spacing.lg)
        }
      }
  }
}

/// 6-digit OTP input field with individual digit boxes
/// Optimized for instant keyboard response
internal struct OTPInputField: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion: Bool

  @Binding internal var code: String
  internal var error: String?
  internal var onComplete: (() -> Void)?
  internal var autoFocus: Bool = true

  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @FocusState private var isFocused: Bool
  @State private var cursorVisible: Bool = true

  private let digitCount: Int = 6
  private var shouldBlink: Bool {
    isFocused && code.count < digitCount && !reduceMotion
  }

  internal var body: some View {
    VStack(spacing: Spacing.xs) {
      // The text field covers the boxes, so tapping anywhere on them opens the keyboard.
      digitBoxes
        .overlay { hiddenTextField }

      // Error message
      if let error, !error.isEmpty {
        Text(error)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexError)
          .multilineTextAlignment(.center)
          .announcesToVoiceOver(error)
          .transition(.opacity)
      }
    }
    .onAppear {
      if autoFocus { isFocused = true }
    }
    .task(id: shouldBlink) {
      cursorVisible = true
      guard shouldBlink else { return }
      while !Task.isCancelled {
        do { try await Task.sleep(for: .milliseconds(500)) } catch { return }
        cursorVisible.toggle()
      }
    }
    .sensoryFeedback(.impact(weight: .light), trigger: code) { _, newValue in
      !newValue.isEmpty && newValue.count < digitCount
    }
    .sensoryFeedback(.impact(weight: .medium), trigger: code) { _, newValue in
      newValue.count == digitCount
    }
  }

  /// The six boxes sit in one row and split into two rows of three when large text makes them too wide.
  @ViewBuilder
  private var digitBoxes: some View {
    Group {
      if dynamicTypeSize.isAccessibilitySize {
        VStack(spacing: Spacing.xs) {
          digitRow(indices: 0..<3)  // swiftlint:disable:this no_magic_numbers
          digitRow(indices: 3..<6)  // swiftlint:disable:this no_magic_numbers
        }
      } else {
        digitRow(indices: 0..<digitCount)
      }
    }
    // The boxes only draw the code. The text field below is the one element VoiceOver reads.
    .accessibilityHidden(true)
  }

  private func digitRow(indices: Range<Int>) -> some View {
    HStack(spacing: Spacing.xs) {
      ForEach(indices, id: \.self) { index in
        DigitBox(
          digit: getDigit(at: index),
          isCurrentPosition: index == code.count && isFocused,
          hasError: error != nil,
          cursorVisible: cursorVisible
        )
      }
    }
  }

  private var hiddenTextField: some View {
    TextField("", text: $code)
      .keyboardType(.numberPad)
      .textContentType(.oneTimeCode)
      .focused($isFocused)
      .foregroundStyle(Color.clear)
      .tint(.clear)
      .accentColor(.clear)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .accessibilityLabel(Text(.securityPasswordOtpLabel))
      .onChange(of: code) { _, newValue in
        handleCodeChange(newValue)
      }
  }

  private func handleCodeChange(_ newValue: String) {
    // Filter non-digits and limit to 6 characters
    let filtered = String(newValue.filter(\.isNumber).prefix(digitCount))
    guard filtered == newValue else {
      // The change this makes comes back here and calls completion.
      code = filtered
      return
    }

    // Call completion when all digits entered
    if filtered.count == digitCount {
      onComplete?()
    }
  }

  private func getDigit(at index: Int) -> String? {
    guard index < code.count else {
      return nil
    }
    let stringIndex: String.Index = code.index(code.startIndex, offsetBy: index)
    return String(code[stringIndex])
  }
}

#Preview {
  VStack(spacing: Spacing.lg) {
    OTPInputField(code: .constant(""))

    OTPInputField(code: .constant("123"))

    OTPInputField(code: .constant("123456"))

    OTPInputField(code: .constant("123"), error: "Invalid code")
  }
  .padding()
  .background(Color.tidexBackground)
}
