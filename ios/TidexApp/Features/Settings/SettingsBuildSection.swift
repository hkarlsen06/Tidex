import SwiftUI
import UIKit

/// The version, build number and commit this app was built from, with a button that copies
/// them for a support message.
struct SettingsBuildSection: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @State private var copyCount = 0
  @State private var showsCopied = false
  @State private var resetTask: Task<Void, Never>?

  private let info = Bundle.main.infoDictionary
  private var version: String? { value(for: "CFBundleShortVersionString") }
  private var build: String? { value(for: "CFBundleVersion") }
  private var commit: String? { value(for: "TIDEX_GIT_COMMIT") }

  var body: some View {
    Section {
    } footer: {
      // At accessibility sizes the button moves under the lines, so a build number keeps one line.
      let layout =
        dynamicTypeSize.isAccessibilitySize
        ? AnyLayout(VStackLayout(spacing: 0)) : AnyLayout(HStackLayout(spacing: Spacing.sm))
      layout {
        VStack(alignment: .leading, spacing: 0) {
          if let version { Text(.settingsVersionNumber(version)) }
          if let build { Text(.settingsVersionBuild(build)) }
          if let commit { Text(verbatim: commit) }
        }
        .lineLimit(1)
        .minimumScaleFactor(0.5)
        .accessibilityElement(children: .combine)

        Button(action: copy) {
          Image(systemName: showsCopied ? "checkmark" : "doc.on.doc")
            .contentTransition(reduceMotion ? .identity : .symbolEffect(.replace))
            .foregroundStyle(Color.tidexBlueText)
            .frame(minWidth: 44, minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.borderless)
        .accessibilityLabel(Text(.settingsVersionCopy))
        .accessibilityIdentifier("settings.build.copy")
      }
      .frame(maxWidth: .infinity)
      .sensoryFeedback(.success, trigger: copyCount)
      .accessibilityIdentifier("settings.build")
    }
  }

  private func value(for key: String) -> String? {
    guard let value = info?[key] as? String, !value.isEmpty else { return nil }
    return value
  }

  /// Support reads one plain line in any language: "Tidex 3.4.0 (20261211.0205) 555b8d9de".
  private func copy() {
    let versionAndBuild = [version, build.map { "(\($0))" }].compactMap(\.self)
    UIPasteboard.general.string = (["Tidex"] + versionAndBuild + [commit].compactMap(\.self))
      .joined(separator: " ")
    copyCount += 1
    showsCopied = true
    AccessibilityNotification.Announcement(String(localized: .settingsAccessibilityCopied)).post()
    resetTask?.cancel()
    resetTask = Task { @MainActor in
      try? await Task.sleep(for: .seconds(2))
      guard !Task.isCancelled else { return }
      showsCopied = false
    }
  }
}
