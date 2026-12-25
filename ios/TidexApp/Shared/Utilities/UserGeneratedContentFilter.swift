// swiftlint:disable:next blanket_disable_command
// swiftlint:disable line_length superfluous_disable_command
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable anonymous_argument_in_multiline_closure explicit_acl explicit_top_level_acl explicit_type_interface
import Foundation

/// The iOS copy of the blocklist in `backend/convex/lib/shared/objectionable.ts`. Change both.
enum UserGeneratedContentFilter {
  /// Matched anywhere, because no ordinary word contains them.
  private static let anywhere: [String] = [
    #"suicide"#,
    #"selvmord"#,
    #"voldtekt"#,
    #"porno"#,
    #"pedophil"#,
    #"pedofil"#,
    #"nakenbilder"#,
    #"nigga"#,
    #"faggot"#,
    #"tranny"#,
    #"tilbakestaende"#,
    #"jodeutryddelse"#,
    #"svarting"#,
    #"pakkis"#,
  ]

  /// Matched as whole words, because ordinary words contain them: Skyss, grape, Thore, torpedo.
  private static let words: [String] = [
    #"kys"#,
    #"kill\s+yourself"#,
    #"ta\s+livet\s+ditt"#,
    #"drep\s+deg\s+selv"#,
    #"rape[ds]?"#,
    #"raping"#,
    #"rapists?"#,
    #"porn"#,
    #"pedos?"#,
    #"nude\s+pics?"#,
    #"send\s+nudes?"#,
    #"nigger(?:s|e|en|ne)?"#,
    #"homo(?:s|er|en|ene)?"#,
    #"retard(?:s|ed)?"#,
    #"heil\s+hitler"#,
    #"nazi(?:s|er|en|ene|st|sten|ster|stene)?"#,
    #"gas\s+the\s+jews"#,
    #"gass\s+jodene"#,
    #"neger(?:e|en|ne)?"#,
    #"jaevla\s+utlending(?:er)?"#,
    #"hore(?:r|n|ne|unge|unger)?"#,
    #"fitte(?:r|n|ne)?"#,
    #"kuk(?:er|en|ene)?"#,
  ]

  private static let regularExpression = try? NSRegularExpression(
    pattern:
      "\(anywhere.joined(separator: "|"))|(?<!\\p{L})(?:\(words.joined(separator: "|")))(?!\\p{L})",
    options: [.caseInsensitive])

  static func containsBlockedText(_ text: String) -> Bool {
    let normalizedText =
      text
      .folding(options: [.caseInsensitive, .diacriticInsensitive], locale: .current)
      .replacingOccurrences(of: "æ", with: "ae")
      .replacingOccurrences(of: "ø", with: "o")
      .replacingOccurrences(of: "å", with: "a")
      .replacingOccurrences(
        of: #"[^A-Za-z0-9]+"#,
        with: " ",
        options: .regularExpression
      )

    let range = NSRange(normalizedText.startIndex..<normalizedText.endIndex, in: normalizedText)
    return regularExpression?.firstMatch(in: normalizedText, range: range) != nil
  }
}
