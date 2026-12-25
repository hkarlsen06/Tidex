import Foundation
import Observation
import os.log

private enum AppearanceSettingsConstants {
  static var logger: Logger {
    Logger(subsystem: "com.tidex.app", category: "AppearanceSettingsViewModel")
  }
}

internal enum StartupTabOption: String, CaseIterable {
  case home
  case sharing
  case shifts
  case stats

  internal static let allCases: [Self] = [.home, .shifts, .stats, .sharing]
}

/// ViewModel for appearance settings
@MainActor
@Observable
internal final class AppearanceSettingsViewModel {
  private static let startupTabCacheKey: String = "defaultStartupTab"

  // MARK: - Published State

  internal var selectedTheme: AppTheme = .system {
    didSet {
      if oldValue != selectedTheme, !isInitialLoad {
        updateTheme()
      }
    }
  }

  internal var selectedCalendarContentColorStyle: CalendarContentColorStyle = .workplace
  {
    didSet {
      if oldValue != selectedCalendarContentColorStyle, !isInitialLoad {
        updateCalendarContentColorStyle()
      }
    }
  }

  internal var showDashboardClockButtons: Bool = true {
    didSet {
      if oldValue != showDashboardClockButtons, !isInitialLoad {
        updateShowDashboardClockButtons()
      }
    }
  }

  internal var selectedStartupTab: StartupTabOption = .home {
    didSet {
      if oldValue != selectedStartupTab, !isInitialLoad {
        updateDefaultStartupTab()
      }
    }
  }

  internal var errorMessage: String?

  // MARK: - Private Properties

  private let settingsRepository: SettingsRepository = SettingsRepository.shared
  private let appearanceManager: AppearanceManager = AppearanceManager.shared
  private var userId: String?
  private var isInitialLoad: Bool = true

  // MARK: - Public Methods

  internal func loadSettings() async {
    errorMessage = nil

    userId = await resolveUserIdForLocalSettings()

    guard let userId else {
      return
    }

    let settings: UserSettings? = settingsRepository.getSettings(for: userId)

    // Update state without triggering saves
    isInitialLoad = true
    if let themeString = settings?.theme,
      let theme = AppTheme(rawValue: themeString)
    {
      selectedTheme = theme
    } else {
      selectedTheme = .system
    }

    let calendarContentStyleRaw: String =
      settings?.effectiveCalendarContentColorStyle
      ?? appearanceManager.calendarContentColorStyle.rawValue
    let calendarContentStyle: CalendarContentColorStyle =
      CalendarContentColorStyle(rawValue: calendarContentStyleRaw) ?? .workplace
    selectedCalendarContentColorStyle = calendarContentStyle
    appearanceManager.setCalendarContentColorStyle(calendarContentStyle)

    showDashboardClockButtons = settings?.effectiveShowDashboardClockButtons ?? true

    let resolvedStartupTabRawValue: String
    if let settings {
      resolvedStartupTabRawValue = settings.effectiveDefaultStartupTab
    } else {
      resolvedStartupTabRawValue =
        UserDefaults.standard.string(forKey: Self.startupTabCacheKey) ?? "home"
    }
    selectedStartupTab = StartupTabOption(rawValue: resolvedStartupTabRawValue) ?? .home
    UserDefaults.standard.set(selectedStartupTab.rawValue, forKey: Self.startupTabCacheKey)

    isInitialLoad = false

    AppearanceSettingsConstants.logger.info("Loaded appearance settings")
  }

  internal func clearError() {
    errorMessage = nil
  }

  // MARK: - Private Methods

  private func resolveUserIdForLocalSettings() async -> String? {
    do {
      return try await AuthSessionManager.shared.localDataUserId()
    } catch {
      AppearanceSettingsConstants.logger.error(
        "Failed to get user session: \(error.localizedDescription)"
      )
      return nil
    }
  }

  private func updateTheme() {
    guard !isInitialLoad, let userId else {
      return
    }

    appearanceManager.setTheme(selectedTheme)

    // Save to repository (automatically triggers sync)
    Task {
      do {
        _ = try await settingsRepository.updateSettings(
          for: userId,
          theme: selectedTheme.rawValue
        )

        AppearanceSettingsConstants.logger.info("Updated theme to: \(self.selectedTheme.rawValue)")
      } catch {
        AppearanceSettingsConstants.logger.error(
          "Failed to save theme: \(error.localizedDescription)"
        )
        errorMessage = ErrorTranslations.translate(error)
      }
    }
  }

  private func updateCalendarContentColorStyle() {
    guard !isInitialLoad, let userId else {
      return
    }

    appearanceManager.setCalendarContentColorStyle(selectedCalendarContentColorStyle)

    Task {
      do {
        _ = try await settingsRepository.updateSettings(
          for: userId,
          calendarContentColorStyle: selectedCalendarContentColorStyle.rawValue
        )

        AppearanceSettingsConstants.logger.info(
          "Updated calendar content color style to: \(self.selectedCalendarContentColorStyle.rawValue)"
        )
      } catch {
        AppearanceSettingsConstants.logger.error(
          "Failed to save calendar content color style: \(error.localizedDescription)"
        )
        errorMessage = ErrorTranslations.translate(
          error, fallback: .appearanceCalendarContentColorSaveError)
      }
    }
  }

  private func updateShowDashboardClockButtons() {
    guard !isInitialLoad, let userId else {
      return
    }

    Task {
      do {
        _ = try await settingsRepository.updateSettings(
          for: userId,
          showDashboardClockButtons: showDashboardClockButtons
        )

        NotificationCenter.default.post(
          name: .dashboardClockButtonsVisibilityDidChange,
          object: nil,
          userInfo: ["isVisible": self.showDashboardClockButtons]
        )

        AppearanceSettingsConstants.logger.info(
          "Updated dashboard clock button visibility to: \(self.showDashboardClockButtons)"
        )
      } catch {
        AppearanceSettingsConstants.logger.error(
          "Failed to save dashboard clock button visibility: \(error.localizedDescription)"
        )
        errorMessage = ErrorTranslations.translate(error)
      }
    }
  }

  private func updateDefaultStartupTab() {
    guard !isInitialLoad, let userId else {
      return
    }

    Task {
      do {
        _ = try await settingsRepository.updateSettings(
          for: userId,
          defaultStartupTab: selectedStartupTab.rawValue
        )
        UserDefaults.standard.set(selectedStartupTab.rawValue, forKey: Self.startupTabCacheKey)

        AppearanceSettingsConstants.logger.info(
          "Updated default startup tab to: \(self.selectedStartupTab.rawValue)"
        )
      } catch {
        AppearanceSettingsConstants.logger.error(
          "Failed to save default startup tab: \(error.localizedDescription)"
        )
        errorMessage = ErrorTranslations.translate(error)
      }
    }
  }
}
