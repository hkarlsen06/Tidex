import Foundation

protocol FriendsMessagingCapabilityProviding {
  var canSendShiftSnapshots: Bool { get }
}

struct FriendsMessagingCapabilities: FriendsMessagingCapabilityProviding {
  static let shared = Self()

  var canSendShiftSnapshots: Bool { true }
}
