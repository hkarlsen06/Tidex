import Foundation

/// Mode for the Add Shift view
/// - single: Add one or more individual shifts on specific dates
/// - recurring: Create a recurring shift pattern
/// - events: Add a private calendar event
internal enum AddShiftMode: String, Identifiable, Codable {
  case events
  case recurring
  case single

  internal static let displayOrder: [Self] = [.single, .events, .recurring]

  internal var id: String { rawValue }

  /// Localization key for the mode title
  internal var titleKey: LocalizedStringResource {
    switch self {
    case .events:
      return .addShiftModeEvents

    case .recurring:
      return .addShiftModeRecurring

    case .single:
      return .addShiftModeSingle
    }
  }
}
