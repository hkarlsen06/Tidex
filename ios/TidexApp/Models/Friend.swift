import Foundation

// MARK: - Notification Frequency

/// How often the user wants notifications from a sharer
enum NotificationFrequency: String, Codable, Equatable {
  case instant
  case summary
  case muted
}

// MARK: - Friend (Bidirectional Share Relationship)

/// A unified friend entry combining both directions of sharing:
/// - sharesWithMe: They share their shifts with me (I can see their shifts)
/// - iShareWith: I share my shifts with them (they can see my shifts)
struct Friend: PersonNaming, Codable, Identifiable, Equatable {
  let id: String
  let email: String?
  let phone: String?
  let username: String?
  let firstName: String?
  let profilePictureUrl: String?
  let oauthAvatarUrl: String?

  /// If they share their shifts with me
  let sharesWithMe: SharesWithMe?

  /// If I share my shifts with them
  let iShareWith: IShareWith?

  // MARK: - Nested Types

  struct SharesWithMe: Codable, Equatable {
    /// Whether I've hidden them from my view
    let hidden: Bool
    /// Whether they allow me to see their earnings
    let showEarningsToMe: Bool
    /// When they started sharing with me (ISO date string)
    let sharedAt: String
    /// How often I want notifications from this sharer
    let notificationFrequency: NotificationFrequency

    /// Whether notifications from this sharer are muted
    var isMuted: Bool {
      notificationFrequency == .muted
    }

    private enum CodingKeys: String, CodingKey {
      case hidden
      case blocked
      case showEarningsToMe
      case sharedAt
      case notificationFrequency
    }

    init(
      hidden: Bool, showEarningsToMe: Bool, sharedAt: String,
      notificationFrequency: NotificationFrequency
    ) {
      self.hidden = hidden
      self.showEarningsToMe = showEarningsToMe
      self.sharedAt = sharedAt
      self.notificationFrequency = notificationFrequency
    }

    init(from decoder: Decoder) throws {
      let container = try decoder.container(keyedBy: CodingKeys.self)
      hidden =
        try container.decodeIfPresent(Bool.self, forKey: .hidden)
        ?? container.decodeIfPresent(Bool.self, forKey: .blocked)
        ?? false
      showEarningsToMe = try container.decode(Bool.self, forKey: .showEarningsToMe)
      sharedAt = try container.decode(String.self, forKey: .sharedAt)
      notificationFrequency =
        try container.decodeIfPresent(NotificationFrequency.self, forKey: .notificationFrequency)
        ?? .instant
    }

    func encode(to encoder: Encoder) throws {
      var container = encoder.container(keyedBy: CodingKeys.self)
      try container.encode(hidden, forKey: .hidden)
      try container.encode(showEarningsToMe, forKey: .showEarningsToMe)
      try container.encode(sharedAt, forKey: .sharedAt)
      try container.encode(notificationFrequency, forKey: .notificationFrequency)
    }

    /// Create a copy with updated hidden status
    internal func with(hidden: Bool) -> Self {
      Self(
        hidden: hidden,
        showEarningsToMe: showEarningsToMe,
        sharedAt: sharedAt,
        notificationFrequency: notificationFrequency
      )
    }

    /// Create a copy with updated notification frequency
    internal func with(notificationFrequency: NotificationFrequency) -> Self {
      Self(
        hidden: hidden,
        showEarningsToMe: showEarningsToMe,
        sharedAt: sharedAt,
        notificationFrequency: notificationFrequency
      )
    }
  }

  struct IShareWith: Codable, Equatable {
    /// Whether I allow them to see my earnings
    let showEarningsToThem: Bool
    /// When I started sharing with them (ISO date string)
    let sharedAt: String
    /// Whether I've muted notifications to them about my shift changes
    let ownerMuted: Bool

    init(showEarningsToThem: Bool, sharedAt: String, ownerMuted: Bool = false) {
      self.showEarningsToThem = showEarningsToThem
      self.sharedAt = sharedAt
      self.ownerMuted = ownerMuted
    }

    init(from decoder: Decoder) throws {
      let container = try decoder.container(keyedBy: CodingKeys.self)
      showEarningsToThem = try container.decode(Bool.self, forKey: .showEarningsToThem)
      sharedAt = try container.decode(String.self, forKey: .sharedAt)
      ownerMuted = try container.decodeIfPresent(Bool.self, forKey: .ownerMuted) ?? false
    }

    /// Create a copy with updated earnings visibility
    internal func with(showEarningsToThem: Bool) -> Self {
      Self(showEarningsToThem: showEarningsToThem, sharedAt: sharedAt, ownerMuted: ownerMuted)
    }

    /// Create a copy with updated owner muted status
    internal func with(ownerMuted: Bool) -> Self {
      Self(showEarningsToThem: showEarningsToThem, sharedAt: sharedAt, ownerMuted: ownerMuted)
    }
  }

  // MARK: - Relationship Status

  /// Both users share with each other
  var isMutual: Bool {
    sharesWithMe != nil && iShareWith != nil
  }

  /// Only I share my shifts with them (they can see mine, but I can't see theirs)
  var isOutgoingOnly: Bool {
    iShareWith != nil && sharesWithMe == nil
  }

  /// Only they share with me (I can see theirs, but they can't see mine)
  var isIncomingOnly: Bool {
    sharesWithMe != nil && iShareWith == nil
  }

  // MARK: - Copy-With Methods (for optimistic updates)

  /// Create a copy with updated sharesWithMe
  internal func with(sharesWithMe: SharesWithMe?) -> Self {
    Self(
      id: id,
      email: email,
      phone: phone,
      username: username,
      firstName: firstName,
      profilePictureUrl: profilePictureUrl,
      oauthAvatarUrl: oauthAvatarUrl,
      sharesWithMe: sharesWithMe,
      iShareWith: iShareWith
    )
  }

  /// Create a copy with updated iShareWith
  internal func with(iShareWith: IShareWith?) -> Self {
    Self(
      id: id,
      email: email,
      phone: phone,
      username: username,
      firstName: firstName,
      profilePictureUrl: profilePictureUrl,
      oauthAvatarUrl: oauthAvatarUrl,
      sharesWithMe: sharesWithMe,
      iShareWith: iShareWith
    )
  }

}

// MARK: - API Response Types

/// Reply of the Convex sharing functions
struct ManageActionResponse: Codable {
  let success: Bool
  let error: String?
  /// Why a share failed, such as "not_found". Missing from servers before November 2026.
  let code: String?
}

// MARK: - Names

/// The names and picture a friend and a sharer both have.
protocol PersonNaming {
  var firstName: String? { get }
  var username: String? { get }
  var email: String? { get }
  var profilePictureUrl: String? { get }
  var oauthAvatarUrl: String? { get }
}

extension PersonNaming {
  /// First name only (first word of displayName), for compact display
  var firstNameOnly: String {
    let name = displayName
    return name.components(separatedBy: " ").first ?? name
  }

  /// Display name (firstName > username > email username > "Unknown")
  var displayName: String {
    if let firstName, !firstName.isEmpty {
      return firstName
    }
    if let username = formattedUsername {
      return username
    }
    if let email, !email.isEmpty {
      return email.components(separatedBy: "@").first ?? email
    }
    return String(localized: .shareRecipientUnknown)
  }

  /// Best available avatar URL
  var avatarUrl: String? {
    profilePictureUrl ?? oauthAvatarUrl
  }

  /// Initials for avatar placeholder
  var initials: String {
    let name = firstName ?? username ?? email ?? "?"
    let components = name.components(separatedBy: " ")
    if components.count >= 2 {
      let first = components[0].prefix(1)
      let last = components[1].prefix(1)
      return "\(first)\(last)".uppercased()
    }
    return String(name.prefix(2)).uppercased()
  }

  /// Contact info to display (username or email), avoiding duplication with display name
  var contactInfo: String? {
    if let username = formattedUsername {
      return firstName?.isEmpty == false ? username : nil
    }

    if let firstName, !firstName.isEmpty, let email, !email.isEmpty {
      return email
    }
    return nil
  }

  var formattedUsername: String? {
    guard let username = username?.trimmingCharacters(in: .whitespacesAndNewlines),
      !username.isEmpty
    else {
      return nil
    }

    return username.hasPrefix("@") ? username : "@\(username)"
  }
}
