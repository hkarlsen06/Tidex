import SwiftUI

/// The version, build number and commit this app was built from, for bug reports.
struct SettingsBuildSection: View {
  var body: some View {
    Section {
    } footer: {
      VStack(spacing: 0) {
        if let versionLine {
          versionLine
        }
        if let gitCommit {
          Text(verbatim: gitCommit)
        }
      }
      .frame(maxWidth: .infinity)
      .accessibilityElement(children: .combine)
      .accessibilityIdentifier("settings.build")
    }
  }

  private var versionLine: Text? {
    let info = Bundle.main.infoDictionary
    guard let version = info?["CFBundleShortVersionString"] as? String,
      let build = info?["CFBundleVersion"] as? String
    else { return nil }
    return Text(.settingsVersion(version, build))
  }

  private var gitCommit: String? {
    let commit = Bundle.main.infoDictionary?["TIDEX_GIT_COMMIT"] as? String
    return commit?.isEmpty == false ? commit : nil
  }
}
