// swiftlint:disable:next blanket_disable_command
// swiftlint:disable explicit_acl explicit_top_level_acl explicit_type_interface
import Intents
import SwiftUI
import TipKit

@main
struct TidexApp: App {
  @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate

  /// UIKit notification publishers for lifecycle events.
  /// Using UIKit notifications instead of @Environment(\.scenePhase) avoids a known
  /// SwiftUI bug where the view tree stops updating after scene phase transitions
  /// (e.g. returning from the system screenshot editor).
  private let didBecomeActive = NotificationCenter.default
    .publisher(for: UIApplication.didBecomeActiveNotification)
  private let willResignActive = NotificationCenter.default
    .publisher(for: UIApplication.willResignActiveNotification)
  private let didEnterBackground = NotificationCenter.default
    .publisher(for: UIApplication.didEnterBackgroundNotification)

  init() {
    // UI journeys and the App Store screenshots must not show tips.
    if ProcessInfo.processInfo.arguments.contains("-ui-testing") {
      Tips.hideAllTipsForTesting()
    }
    try? Tips.configure()
    ConnectAIAnnouncement.resolveOnLaunch()
  }

  var body: some Scene {
    WindowGroup {
      RootView()
        .overlay {
          WindowAppearanceConfigurator()
            .frame(width: 0, height: 0)
            .allowsHitTesting(false)
        }
        .onOpenURL { url in
          AppLifecycleHandler.shared.handleOpenURL(url)
        }
        .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
          AppLifecycleHandler.shared.handleUserActivity(activity)
        }
        .onContinueUserActivity(NSStringFromClass(INSendMessageIntent.self)) { activity in
          AppLifecycleHandler.shared.handleUserActivity(activity)
        }
        .onReceive(didBecomeActive) { _ in
          AppLifecycleHandler.shared.handleDidBecomeActive()
        }
        .onReceive(willResignActive) { _ in
          AppLifecycleHandler.shared.handleWillResignActive()
        }
        .onReceive(didEnterBackground) { _ in
          AppLifecycleHandler.shared.handleDidEnterBackground()
        }
    }
  }
}
