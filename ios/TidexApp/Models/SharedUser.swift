import Foundation

// MARK: - Sharer Data

/// A user who has shared their shifts with the current user
internal struct SharedUser: PersonNaming, Codable, Identifiable, Equatable, Hashable {

  internal let id: String
  internal let email: String?
  internal let phone: String?
  internal let username: String?
  internal let firstName: String?
  internal let profilePictureUrl: String?
  internal let oauthAvatarUrl: String?
  internal let sharedAt: String
  /// Whether this user allows the viewer to see earnings
  internal let showEarnings: Bool
  /// Whether the viewer has hidden this sharer from the main list
  internal let hidden: Bool
  /// Whether this sharer has any shared shift history or recurring shifts at all.
  internal let hasSharedCalendarContent: Bool
  /// Most recent shared shift date, when one exists.
  internal let latestSharedShiftDate: String?
  /// Whether this sharer has recurring shifts that can generate future months.
  internal let hasRecurringSharedShifts: Bool

  internal init(
    id: String,
    email: String?,
    phone: String?,
    firstName: String?,
    profilePictureUrl: String?,
    oauthAvatarUrl: String?,
    sharedAt: String,
    showEarnings: Bool,
    hidden: Bool,
    hasSharedCalendarContent: Bool = false,
    latestSharedShiftDate: String? = nil,
    hasRecurringSharedShifts: Bool = false,
    username: String? = nil
  ) {
    self.id = id
    self.email = email
    self.phone = phone
    self.username = username
    self.firstName = firstName
    self.profilePictureUrl = profilePictureUrl
    self.oauthAvatarUrl = oauthAvatarUrl
    self.sharedAt = sharedAt
    self.showEarnings = showEarnings
    self.hidden = hidden
    self.hasSharedCalendarContent = hasSharedCalendarContent
    self.latestSharedShiftDate = latestSharedShiftDate
    self.hasRecurringSharedShifts = hasRecurringSharedShifts
  }

  internal init(from decoder: Decoder) throws {
    let container: KeyedDecodingContainer<CodingKeys> =
      try decoder.container(keyedBy: CodingKeys.self)
    id = try container.decode(String.self, forKey: .id)
    email = try container.decodeIfPresent(String.self, forKey: .email)
    phone = try container.decodeIfPresent(String.self, forKey: .phone)
    username = try container.decodeIfPresent(String.self, forKey: .username)
    firstName = try container.decodeIfPresent(String.self, forKey: .firstName)
    profilePictureUrl = try container.decodeIfPresent(String.self, forKey: .profilePictureUrl)
    oauthAvatarUrl = try container.decodeIfPresent(String.self, forKey: .oauthAvatarUrl)
    sharedAt = try container.decode(String.self, forKey: .sharedAt)
    showEarnings = try container.decode(Bool.self, forKey: .showEarnings)
    hidden =
      try container.decodeIfPresent(Bool.self, forKey: .hidden)
      ?? false
    hasSharedCalendarContent =
      try container.decodeIfPresent(Bool.self, forKey: .hasSharedCalendarContent)
      ?? false
    latestSharedShiftDate = try container.decodeIfPresent(
      String.self,
      forKey: .latestSharedShiftDate
    )
    hasRecurringSharedShifts =
      try container.decodeIfPresent(Bool.self, forKey: .hasRecurringSharedShifts)
      ?? false
  }
}
