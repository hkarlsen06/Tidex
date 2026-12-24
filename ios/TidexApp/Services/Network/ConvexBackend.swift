// setDeviceToken is SPI: the only way to end Clerk's session on the device without the network.
@_spi(FrameworkIntegration) import ClerkKit
import Foundation
import os.log

private let logger = Logger(subsystem: "no.tidex.app", category: "ConvexBackend")

extension ConvexAPI {
  /// The deployment for this build. The screenshot fixture gets an unreachable address, so
  /// nothing it does reaches a real deployment.
  static var appDeploymentURL: URL {
    #if DEBUG
      if AppStoreScreenshotFixture.isActive { return URL(string: "http://127.0.0.1:1")! }
    #endif
    return configuredURL
  }

  /// Calls as the signed-in user.
  static let app = ConvexAPI(
    deploymentURL: appDeploymentURL,
    token: { forceRefresh in
      try await AuthSessionManager.shared.convexToken(forceRefresh: forceRefresh)
    }
  )

  /// Calls without a user, for public functions such as the onboarding funnel.
  static let anonymous = ConvexAPI(deploymentURL: appDeploymentURL, token: { _ in nil })
}

enum ClerkSetup {
  /// The keychain group every Tidex target shares (`keychain-access-groups`).
  static let sharedAccessGroup = "48ZSLD4RMP.no.tidex.shared"

  /// Call once at launch, before anything reads `Clerk.shared`. Clerk restores the stored
  /// session synchronously, so `Clerk.shared.session` is set when this returns.
  @MainActor
  static func configure() {
    let key = Bundle.main.infoDictionary?["CLERK_PUBLISHABLE_KEY"] as? String ?? ""
    Clerk.configure(
      publishableKey: key,
      options: .init(
        keychainConfig: .init(
          service: SharedKeychainStorage.clerkKeychainService,
          accessGroup: sharedAccessGroup
        )
      )
    )
  }
}

extension ClerkSetup {
  /// Ends the Clerk session on this device without a request, for a sign-out that couldn't
  /// reach Clerk. Clearing the device token also clears Clerk's cached client, so the next
  /// launch is signed out. The server session stays until it expires, with nobody holding it.
  @MainActor
  static func forgetLocalSession() async {
    let current = SharedKeychainStorage.clerkDeviceToken
    _ = try? await Clerk.shared.setDeviceToken(nil, expected: current)
  }
}
