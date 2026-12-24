import Foundation

/// A push registration that sign-out could not remove from the server, because the phone was
/// offline. The session is gone once a connection is back, so the server accepts the device id,
/// the APNs token and the Clerk session the phone registered under in its place. A sign-in on
/// the phone puts a new session on the server's row, and this one then matches nothing.
struct PendingDeviceUnregistration: Codable, Equatable, Sendable {
  let deviceId: String
  let apnsToken: String
  let clerkSessionId: String

  enum CodingKeys: String, CodingKey {
    case deviceId = "device_id"
    case apnsToken = "apns_token"
    case clerkSessionId = "clerk_session_id"
  }

  /// Its own suite, because sign-out wipes the standard defaults right after this is stored.
  static let defaults = UserDefaults(suiteName: "no.tidex.app.device") ?? .standard
  private static let key = "pending_device_unregistration"

  static func stored(in defaults: UserDefaults = defaults) -> Self? {
    guard let data = defaults.data(forKey: key) else { return nil }
    return try? JSONDecoder().decode(Self.self, from: data)
  }

  func remember(in defaults: UserDefaults = Self.defaults) {
    defaults.set(try? JSONEncoder().encode(self), forKey: Self.key)
  }

  /// Called when this phone has registered again: its row on the server now belongs to the
  /// account that signed in.
  static func clear(in defaults: UserDefaults = defaults) {
    defaults.removeObject(forKey: key)
  }

  /// Asks the server to drop the stored registration. It stays stored until the server has
  /// answered, so a call that fails offline is made again the next time the app is opened or
  /// the connection returns.
  static func retry(
    in defaults: UserDefaults = defaults,
    send: (Self) async throws -> Void = sendToServer
  ) async {
    guard let pending = stored(in: defaults) else { return }
    do {
      try await send(pending)
    } catch {
      return
    }
    // A sign-out that failed while the call was in flight may have stored a newer one.
    if stored(in: defaults) == pending { clear(in: defaults) }
  }

  private static func sendToServer(_ pending: Self) async throws {
    _ = try await ConvexAPI.anonymous.mutation(
      "devices:forgetSignedOutDevice", pending, as: ConvexAPI.Ignored.self)
  }
}
