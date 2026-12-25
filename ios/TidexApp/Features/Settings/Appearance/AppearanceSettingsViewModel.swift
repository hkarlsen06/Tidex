import Foundation
import Observation
import os.log

private let kLogger = Logger(
  subsystem: "com.tidex.app", category: "AppearanceSettingsViewModel")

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

    userId = await AuthSessionManager.shared.localDataUserIdOrNil()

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

    kLogger.info("Loaded appearance settings")
  }

  internal func clearError() {
    errorMessage = nil
  }

  // MARK: - Private Methods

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

        kLogger.info("Updated theme to: \(self.selectedTheme.rawValue)")
      } catch {
        kLogger.error(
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

        kLogger.info(
          "Updated calendar content color style to: \(self.selectedCalendarContentColorStyle.rawValue)"
        )
      } catch {
        kLogger.error(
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

        kLogger.info(
          "Updated dashboard clock button visibility to: \(self.showDashboardClockButtons)"
        )
      } catch {
        kLogger.error(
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

        kLogger.info(
          "Updated default startup tab to: \(self.selectedStartupTab.rawValue)"
        )
      } catch {
        kLogger.error(
          "Failed to save default startup tab: \(error.localizedDescription)"
        )
        errorMessage = ErrorTranslations.translate(error)
      }
    }
  }
}
