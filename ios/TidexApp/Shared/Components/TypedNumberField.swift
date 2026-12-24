import SwiftUI

/// Reads a number the way people type it. The decimal pad follows the device region, so with the
/// app in English and the region set to Norway it types a comma that an English number format
/// reads as a grouping mark: "37,5" became 37.
enum TypedNumber {
  /// A percentage, an hour count or another small number, with a comma or a period before the
  /// decimals. Nil when the text is not a number.
  static func parse(_ text: String, maxFractionDigits: Int = 2) -> Double? {
    let compact =
      text
      .trimmingCharacters(in: .whitespacesAndNewlines)
      .replacingOccurrences(of: "\u{00a0}", with: "")
      .replacingOccurrences(of: " ", with: "")
      .replacingOccurrences(of: ",", with: ".")
    guard !compact.isEmpty, let value = Double(compact), value.isFinite else { return nil }
    let scale = pow(10, Double(maxFractionDigits))
    return (value * scale).rounded() / scale
  }
}

/// A number field whose binding always holds what is typed, so a Save tapped while the field
/// still has focus saves the number on screen. `TextField(value:format:)` writes its binding
/// only when editing ends.
struct TypedNumberField: View {
  @Binding var value: Double
  var maxFractionDigits = 2
  /// Whether the field has focus. The caller owns the focus state.
  let isFocused: Bool

  @State private var text = ""

  var body: some View {
    TextField("", text: $text)
      .onAppear { text = display(value) }
      .onChange(of: text) { _, typed in
        guard isFocused, let parsed = parse(typed), parsed != value else { return }
        value = parsed
      }
      .onChange(of: value) { _, newValue in
        // A preset, a slider or a limit changed the number from outside.
        if !isFocused || parse(text) != newValue { text = display(newValue) }
      }
      .onChange(of: isFocused) { _, focused in
        if !focused { text = display(value) }
      }
  }

  private func parse(_ text: String) -> Double? {
    TypedNumber.parse(text, maxFractionDigits: maxFractionDigits)
  }

  private func display(_ value: Double) -> String {
    value.formatted(.number.precision(.fractionLength(0...maxFractionDigits)).locale(.appLocale))
  }
}
