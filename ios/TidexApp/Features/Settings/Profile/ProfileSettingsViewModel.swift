import ClerkKit
import Foundation
import Observation

private struct UsernameArgs: Encodable, Sendable {
  let username: String
}

private struct ProfilePictureReply: Decodable {
  let url: String?
}

/// View model for profile settings
/// Handles profile data loading, name editing, avatar management, and account deletion
@MainActor
@Observable
final class ProfileSettingsViewModel {
  enum ScheduleTimeZoneLoadState {
    case loading
    case loaded(String?)
    case failed
  }

  // MARK: - Dependencies

  private let settingsRepository: SettingsRepository
  private let syncCoordinator: SyncCoordinator

  // MARK: - Published State

  /// User's display name (editable)
  var displayName: String = ""
  /// User's email address (read-only display)
  var email: String = ""
  /// User's username (editable, used for friend lookup)
  var username: String = ""
  /// User's profile picture URL
  var profilePictureUrl: String?
  /// User ID
  private(set) var userId: String?

  /// Whether user has password authentication (can change email)
  private(set) var hasPassword = false
  /// Whether user is OAuth-only (cannot change email)
  private(set) var isOAuthOnly = false

  /// Loading states
  private(set) var isLoading = false
  private(set) var scheduleTimeZoneLoadState = ScheduleTimeZoneLoadState.loading
  private(set) var isSavingScheduleTimeZone = false

  var scheduleTimeZone: String? {
    guard case .loaded(let zone) = scheduleTimeZoneLoadState else { return nil }
    return zone
  }

  var canEditScheduleTimeZone: Bool {
    guard case .loaded = scheduleTimeZoneLoadState else { return false }
    return !isLoading && !isSavingScheduleTimeZone && !isOfflineProfileFallback
  }

  var scheduleZoneDiffersFromDevice: Bool {
    guard let scheduleTimeZone, let zone = TimeZone(identifier: scheduleTimeZone) else {
      return false
    }
    return zone.secondsFromGMT() != TimeZone.current.secondsFromGMT()
  }

  func saveScheduleTimeZone(_ zone: String) async {
    guard let userId, canEditScheduleTimeZone else { return }
    isSavingScheduleTimeZone = true
    defer { isSavingScheduleTimeZone = false }
    do {
      let saved: String = try await ConvexAPI.app.mutation(
        "scheduleTimeZone:setMine",
        [
          "time_zone": AnyJSON.string(zone), "expected_user_id": .string(userId),
        ])
      guard self.userId == userId else { return }
      scheduleTimeZoneLoadState = .loaded(saved)
    } catch {
      errorMessage = ErrorTranslations.translate(error, fallback: .commonErrorGeneric)
    }
  }
  private(set) var isSavingName = false
  private(set) var isSavingUsername = false
  private(set) var isUploadingAvatar = false
  private(set) var isDeletingAccount = false
  private(set) var isChangingEmail = false

  /// Error message to display
  var errorMessage: String?
  /// Username-specific validation or save error shown near the username field
  var usernameErrorMessage: String?
  /// Whether profile data was loaded from partial offline fallback state
  private(set) var isOfflineProfileFallback = false

  /// Email change state
  var showEmailChangeSheet = false
  var newEmail: String = ""
  /// Clerk emailed a code to `newEmail`, and the sheet asks for it.
  var awaitingEmailCode = false
  var emailCode: String = ""

  /// Delete account confirmation state
  var showDeleteConfirmation = false
  var deleteConfirmText = ""

  // MARK: - Private State

  /// Original display name (for detecting changes)
  private var originalDisplayName: String = ""
  /// Original username (for detecting changes)
  private var originalUsername: String = ""
  /// The new address while its code is pending.
  private var pendingEmailAddress: EmailAddress?

  // MARK: - Initialization

  init(
    settingsRepository: SettingsRepository? = nil,
    syncCoordinator: SyncCoordinator? = nil,
  ) {
    self.settingsRepository = settingsRepository ?? SettingsRepository.shared
    self.syncCoordinator = syncCoordinator ?? SyncCoordinator.shared
    hydrateCachedProfileForImmediateDisplay()
  }

  // MARK: - Load Profile

  /// Load the user's profile data
  func loadProfile() async {
    isLoading = true
    scheduleTimeZoneLoadState = .loading
    errorMessage = nil
    isOfflineProfileFallback = false
    hydrateCachedProfileForImmediateDisplay()

    do {
      let session = try await AuthSessionManager.shared.getSession()
      userId = session.normalizedUserId
      do {
        let zone: String? = try await ConvexAPI.app.query("scheduleTimeZone:mine")
        scheduleTimeZoneLoadState = .loaded(zone)
      } catch {
        scheduleTimeZoneLoadState = .failed
      }
      displayName = session.user.name ?? ""
      originalDisplayName = displayName

      // Clerk holds the email and the sign-in methods. They are on the device already.
      // While an admin acts as someone else, Clerk's user is still the admin. The rows show the
      // other person's values, and nothing on this screen writes to Clerk.
      let clerkUser = isActingAsAnotherUser ? nil : Clerk.shared.user
      email = clerkUser?.primaryEmailAddress?.emailAddress ?? session.user.email ?? ""

      do {
        let name: String? = try await ConvexAPI.app.query("sharing:myUsername")
        username = name ?? ""
        originalUsername = username
      } catch {
        // Keep the last known name. Empty would read as having no username.
        username = originalUsername
      }

      // Determine authentication capabilities
      hasPassword = clerkUser?.passwordEnabled ?? false
      isOAuthOnly = !hasPassword && !(clerkUser?.verifiedExternalAccounts.isEmpty ?? true)

      // Get profile picture from local settings
      if let currentUserId = userId,
        let settings = settingsRepository.getSettings(for: currentUserId)
      {
        profilePictureUrl = settings.profile_picture_url
      }

    } catch {
      scheduleTimeZoneLoadState = .failed
      if ErrorTranslations.isOffline(error) {
        loadOfflineProfileFallback()
      } else {
        errorMessage = ErrorTranslations.translate(error, fallback: .profileErrorsLoadFailed)
      }
    }

    isLoading = false
  }

  private func applyCachedProfile(offlineUserId: String) {
    userId = offlineUserId

    let cachedDisplayName = AppCoordinator.shared.userDisplayName
      .trimmingCharacters(in: .whitespacesAndNewlines)
    if !cachedDisplayName.isEmpty, cachedDisplayName != "User" {
      displayName = cachedDisplayName
      originalDisplayName = displayName
    }

    email = ""
    hasPassword = false
    isOAuthOnly = false

    if let settings = settingsRepository.getSettings(for: offlineUserId) {
      profilePictureUrl = settings.profile_picture_url
    } else {
      profilePictureUrl = AppCoordinator.shared.userAvatarUrl
    }
  }

  private func hydrateCachedProfileForImmediateDisplay() {
    guard
      let cachedUserId = AppCoordinator.shared.getCurrentUserId()
        ?? AuthSessionManager.shared.offlineUserIdFallback()
    else {
      return
    }

    applyCachedProfile(offlineUserId: cachedUserId)
  }

  private func loadOfflineProfileFallback() {
    guard let offlineUserId = AuthSessionManager.shared.offlineUserIdFallback() else {
      errorMessage = String(localized: .profileErrorsLoadFailed)
      return
    }

    applyCachedProfile(offlineUserId: offlineUserId)
    isOfflineProfileFallback = true
  }

  // MARK: - Name Editing

  /// Save the display name
  private func saveName() async {
    guard !isActingAsAnotherUser, let currentUserId = userId else { return }
    guard displayName != originalDisplayName else { return }

    let normalizedDisplayName = displayName.trimmingCharacters(in: .whitespacesAndNewlines)
    if UserGeneratedContentFilter.containsBlockedText(normalizedDisplayName) {
      displayName = originalDisplayName
      errorMessage = String(localized: .profileErrorsNameSafetyFilter)
      return
    }

    isSavingName = true
    errorMessage = nil

    do {
      // Friends read the name from Clerk. The users row follows through the sync action.
      let parts = normalizedDisplayName.split(separator: " ", maxSplits: 1).map(String.init)
      _ = try await Clerk.shared.user?.update(
        .init(firstName: parts.first ?? "", lastName: parts.count > 1 ? parts[1] : ""))
      _ = try await ConvexAPI.app.action("users:syncFromClerk", as: ConvexAPI.Ignored.self)
      _ = try? await AuthSessionManager.shared.forceRefresh()

      displayName = normalizedDisplayName
      originalDisplayName = normalizedDisplayName

      // Update AppCoordinator's display name
      AppCoordinator.shared.updateDisplayName(normalizedDisplayName)

      // Trigger sync to push changes
      Task {
        _ = await syncCoordinator.sync(reason: .foreground, userId: currentUserId)
      }

    } catch {
      displayName = originalDisplayName
      errorMessage = ErrorTranslations.translate(error, fallback: .profileErrorsSaveFailed)
    }

    isSavingName = false
  }

  func saveNameNow() async {
    await saveName()
  }

  // MARK: - Username Editing

  func onUsernameChanged() {
    guard !isOfflineProfileFallback else { return }

    let sanitizedUsername = Self.sanitizeUsernameInput(username)
    if username != sanitizedUsername {
      username = sanitizedUsername
    }

    errorMessage = nil
    usernameErrorMessage = nil
  }

  func saveUsernameNow() async {
    await saveUsername()
  }

  var canSaveUsername: Bool {
    !isOfflineProfileFallback && !isSavingUsername && username != originalUsername
  }

  private func saveUsername() async {
    let normalizedUsername = Self.normalizeUsername(username)
    if username != normalizedUsername {
      username = normalizedUsername
    }

    guard username != originalUsername else { return }

    guard normalizedUsername.isEmpty || Self.isValidUsername(normalizedUsername) else {
      setUsernameError(String(localized: .profileErrorsUsernameInvalid))
      return
    }

    if UserGeneratedContentFilter.containsBlockedText(normalizedUsername) {
      setUsernameError(String(localized: .profileErrorsNameSafetyFilter))
      return
    }

    isSavingUsername = true
    errorMessage = nil
    usernameErrorMessage = nil

    do {
      let saved: String? = try await ConvexAPI.app.mutation(
        "sharing:setMyUsername", UsernameArgs(username: normalizedUsername))
      username = saved ?? ""
      originalUsername = username
    } catch {
      username = originalUsername
      if let message = ErrorTranslations.translate(
        error, fallback: .profileErrorsUsernameSaveFailed)
      {
        setUsernameError(message)
      }
    }

    isSavingUsername = false
  }

  private func setUsernameError(_ message: String) {
    username = originalUsername
    usernameErrorMessage = message
    errorMessage = message
  }

}

extension ProfileSettingsViewModel {
  // MARK: - Email Change

  /// Whether the user can change their email (has password auth)
  var canChangeEmail: Bool {
    hasPassword && !isOAuthOnly && !isActingAsAnotherUser
  }

  /// Whether an admin is acting as this user. The name, the email and the sign-in methods are
  /// saved through Clerk, whose user is then still the admin, so a save would change the admin.
  var isActingAsAnotherUser: Bool {
    ImpersonationManager.shared.isImpersonating
  }

  /// Validate email format
  private func isValidEmail(_ email: String) -> Bool {
    let emailRegex = "^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$"
    return email.range(of: emailRegex, options: .regularExpression) != nil
  }

  /// Add the new address in Clerk and email it a code
  func initiateEmailChange() async {
    // Prevent duplicate taps
    guard !isChangingEmail else { return }

    guard canChangeEmail else {
      errorMessage = String(localized: .profileEmailChangeErrorsOauthOnly)
      return
    }

    guard isValidEmail(newEmail) else {
      errorMessage = String(localized: .profileEmailChangeErrorsInvalidEmail)
      return
    }

    guard newEmail.lowercased() != email.lowercased() else {
      errorMessage = String(localized: .profileEmailChangeErrorsSameEmail)
      return
    }

    isChangingEmail = true
    errorMessage = nil

    do {
      guard let user = Clerk.shared.user else { throw AuthError.sessionMissing }
      // An earlier attempt that stopped halfway leaves its address on the account, and Clerk
      // won't add it twice.
      let existing = user.emailAddresses.first {
        $0.emailAddress.lowercased() == newEmail.lowercased()
      }
      if let existing, existing.verification?.status == .verified {
        try await makePrimary(existing, for: user)
      } else if let existing {
        pendingEmailAddress = try await existing.sendCode()
        awaitingEmailCode = true
      } else {
        pendingEmailAddress = try await user.createEmailAddress(newEmail).sendCode()
        awaitingEmailCode = true
      }
    } catch {
      errorMessage = AuthService.message(for: error)
    }

    isChangingEmail = false
  }

  /// Check the code, make the new address the primary one and drop the old one
  func confirmEmailChange() async {
    guard !isChangingEmail, !isActingAsAnotherUser, let pending = pendingEmailAddress,
      let user = Clerk.shared.user
    else { return }

    isChangingEmail = true
    errorMessage = nil

    do {
      // A retry after a later step failed must not check the code again: Clerk refuses a used one.
      let verified =
        pending.verification?.status == .verified
        ? pending : try await pending.verifyCode(emailCode)
      pendingEmailAddress = verified
      try await makePrimary(verified, for: user)
    } catch {
      emailCode = ""
      errorMessage =
        AuthService.isInvalidVerificationCode(error)
        ? String(localized: .signupVerifyErrorsInvalidCode) : AuthService.message(for: error)
    }

    isChangingEmail = false
  }

  private func makePrimary(_ address: EmailAddress, for user: User) async throws {
    let oldAddress = user.primaryEmailAddress
    _ = try await user.update(.init(primaryEmailAddressId: address.id))
    // The change is made. A leftover old address still works for sign-in until it is removed, and
    // the server reads the new address from Clerk again later if this sync fails.
    if let oldAddress, oldAddress.id != address.id {
      _ = try? await oldAddress.destroy()
    }
    _ = try? await ConvexAPI.app.action("users:syncFromClerk", as: ConvexAPI.Ignored.self)
    _ = try? await AuthSessionManager.shared.forceRefresh()
    email = address.emailAddress
    Haptics.play(.success)
    resetEmailChangeState()
  }

  /// Reset email change state
  func resetEmailChangeState() {
    newEmail = ""
    emailCode = ""
    awaitingEmailCode = false
    pendingEmailAddress = nil
    showEmailChangeSheet = false
  }

  // MARK: - Avatar Upload

  /// Sends the image to the deployment, which stores it and replaces the previous one.
  /// - Returns: The URL of the stored picture.
  private func uploadAvatarFile(_ jpeg: Data) async throws -> String {
    var forceRefresh = false
    while true {
      var request = URLRequest(url: ConvexAPI.configuredSiteURL.appending(path: "profile-picture"))
      request.httpMethod = "POST"
      request.setValue("image/jpeg", forHTTPHeaderField: "Content-Type")
      if let token = try await AuthSessionManager.shared.convexToken(forceRefresh: forceRefresh) {
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
      }
      let (data, response) = try await URLSession.shared.upload(for: request, from: jpeg)
      let status = (response as? HTTPURLResponse)?.statusCode ?? 0
      if status == 401, !forceRefresh {
        forceRefresh = true
        continue
      }
      guard status == 200,
        let url = try JSONDecoder().decode(ProfilePictureReply.self, from: data).url
      else { throw URLError(.badServerResponse) }
      return url
    }
  }

  /// Upload a new profile picture
  /// - Parameter jpeg: The cropped picture. It stays a JPEG, because Chrome and Firefox can't show
  ///   HEIC in the web app and iOS can't write WebP.
  func uploadProfilePicture(_ jpeg: Data) async {
    // Prevent duplicate taps
    guard !isUploadingAvatar else { return }
    guard let currentUserId = userId else { return }

    isUploadingAvatar = true
    errorMessage = nil
    defer { isUploadingAvatar = false }
    let previousUrl = profilePictureUrl

    do {
      let publicUrl = try await uploadAvatarFile(jpeg)
      _ = try await settingsRepository.updateSettings(
        for: currentUserId, profilePictureUrl: publicUrl)

      if let previousUrl, let url = URL(string: previousUrl) {
        ImageCache.shared.remove(for: url)
      }
      profilePictureUrl = publicUrl

      // Update AppCoordinator's avatar URL
      AppCoordinator.shared.updateAvatarUrl(publicUrl)

      Haptics.play(.success)
    } catch {
      errorMessage = ErrorTranslations.translate(error, fallback: .profileErrorsUploadFailed)
      Haptics.play(.error)
    }
  }

  /// Remove the profile picture
  func removeProfilePicture() async {
    guard !isUploadingAvatar else { return }
    guard let currentUserId = userId else { return }
    guard let currentUrl = profilePictureUrl else { return }

    isUploadingAvatar = true
    errorMessage = nil
    defer { isUploadingAvatar = false }

    do {
      _ = try await ConvexAPI.app.mutation(
        "userSettings:clearProfilePicture", as: ConvexAPI.Ignored.self)
      _ = try await settingsRepository.clearProfilePictureUrl(for: currentUserId)

      if let url = URL(string: currentUrl) {
        ImageCache.shared.remove(for: url)
      }
      profilePictureUrl = nil
      AppCoordinator.shared.updateAvatarUrl(nil)

      Haptics.play(.success)
    } catch {
      errorMessage = ErrorTranslations.translate(error, fallback: .profileErrorsSaveFailed)
      Haptics.play(.error)
    }
  }

}

extension ProfileSettingsViewModel {
  // MARK: - Account Deletion

  /// Expected confirmation text for account deletion
  var expectedDeleteConfirmText: String {
    String(localized: .profileDangerZoneDeleteAccountConfirmText)
  }

  /// Whether the delete confirmation text matches
  var canConfirmDelete: Bool {
    deleteConfirmText == expectedDeleteConfirmText
  }

  /// Delete the user's account with the Convex `account:deleteAccount` action
  func deleteAccount() async {
    // Prevent duplicate taps
    guard !isDeletingAccount else { return }

    guard canConfirmDelete else {
      errorMessage = String(localized: .profileDangerZoneDeleteAccountErrorsConfirmMismatch)
      return
    }

    isDeletingAccount = true
    errorMessage = nil

    do {
      struct DeleteAccountResponse: Decodable {
        let success: Bool
      }

      // Deletion batches and Clerk cleanup can take longer than a normal data request.
      let response: DeleteAccountResponse = try await ConvexAPI.app.action(
        "account:deleteAccount", timeout: 120)

      if response.success {
        // Account deleted successfully. Clear local data and the Clerk session.
        Haptics.play(.warning)
        await AppCoordinator.shared.signOut()
      } else {
        throw URLError(.badServerResponse)
      }

    } catch {
      errorMessage = ErrorTranslations.translate(
        error, fallback: .profileDangerZoneDeleteAccountErrorsDeleteFailed)
      Haptics.play(.error)
      isDeletingAccount = false
    }
  }
}
