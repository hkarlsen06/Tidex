// swiftlint:disable:next blanket_disable_command
// swiftlint:disable line_length superfluous_disable_command
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable conditional_returns_on_newline explicit_acl explicit_type_interface no_magic_numbers
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable type_contents_order
import Foundation

extension String {
  /// Uppercase only the first character using the provided locale.
  /// Unlike `.capitalized`, this preserves casing for subsequent words (e.g. "I morgen").
  func sentenceCased(locale: Locale = .appLocale) -> String {
    guard !isEmpty else { return self }
    return prefix(1).uppercased(with: locale) + dropFirst()
  }
}
