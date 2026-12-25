// swiftlint:disable:next blanket_disable_command
// swiftlint:disable line_length superfluous_disable_command
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable accessibility_label_for_image conditional_returns_on_newline explicit_acl explicit_top_level_acl
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable explicit_type_interface no_magic_numbers number_separator prefer_condition_list
import SwiftUI

struct EventReminderEditorSection: View {
  @Binding var reminderTimes: [Int]
  @Binding var anchorTime: Date?
  let isAllDay: Bool
  let isEditable: Bool
  let showsPastEventHint: Bool

  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @State private var showTimePickerSheet = false
  @State private var editingTimeIndex: Int?
  @State private var pickerHours = 1
  @State private var pickerMinutes = 0
  @State private var pickerDaysBefore = 0
  @State private var pickerAnchorTime = Date()

  private var canAddReminder: Bool {
    reminderTimes.count < 4
  }

  private var sortedReminderTimes: [Int] {
    reminderTimes.sorted(by: >)
  }

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.md) {
      header

      if sortedReminderTimes.isEmpty, !isEditable {
        emptyState
      } else if !sortedReminderTimes.isEmpty {
        reminderRows
      }

      if isEditable, canAddReminder {
        addReminderButton
      }

      if showsPastEventHint {
        Text(.eventsNotificationsPastEventHint)
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextMuted)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .sheet(isPresented: $showTimePickerSheet) {
      Group {
        if isAllDay {
          EventAllDayReminderPickerSheet(
            daysBefore: $pickerDaysBefore,
            anchorTime: $pickerAnchorTime,
            isEditing: editingTimeIndex != nil,
            onSave: savePickerTime,
            onDelete: editingTimeIndex != nil ? { deleteCurrentReminderTime() } : nil,
            onCancel: { showTimePickerSheet = false }
          )
        } else {
          ReminderTimePickerSheet(
            hours: $pickerHours,
            minutes: $pickerMinutes,
            isEditing: editingTimeIndex != nil,
            context: .event,
            onSave: savePickerTime,
            onDelete: editingTimeIndex != nil ? { deleteCurrentReminderTime() } : nil,
            onCancel: { showTimePickerSheet = false }
          )
        }
      }
      .presentationDetents(dynamicTypeSize.isAccessibilitySize ? [.large] : [.medium])
    }
    .sensoryFeedback(.impact(weight: .light), trigger: showTimePickerSheet) { _, isShowing in
      isShowing
    }
  }

  private var header: some View {
    VStack(alignment: .leading, spacing: Spacing.xxs) {
      Text(.eventsNotificationsSectionTitle)
        .font(.tidexBodyMedium)
        .foregroundStyle(Color.tidexTextPrimary)

      Text(.eventsNotificationsSectionDescription)
        .font(.tidexFootnote)
        .foregroundStyle(Color.tidexTextSecondary)
    }
  }

  private var emptyState: some View {
    Text(.eventsNotificationsNone)
      .font(.tidexSubheadline)
      .foregroundStyle(Color.tidexTextMuted)
  }

  private var reminderRows: some View {
    VStack(spacing: Spacing.sm) {
      ForEach(Array(sortedReminderTimes.enumerated()), id: \.offset) { index, minutes in
        Button {
          guard isEditable else { return }
          prepareForEditingTime(minutes)
        } label: {
          HStack(spacing: Spacing.sm) {
            Image(systemName: "bell.fill")
              .font(.tidexBody)
              .foregroundStyle(Color.tidexBlueText)
              .frame(width: 24)
              .accessibilityHidden(true)

            Text(reminderLabel(for: minutes))
              .font(.tidexSubheadline)
              .foregroundStyle(Color.tidexTextPrimary)

            Spacer()

            if isEditable {
              Image(systemName: "pencil")
                .font(.tidexSubheadline)
                .foregroundStyle(Color.tidexTextMuted)
                .accessibilityHidden(true)
            }
          }
          .frame(minHeight: 44)
          .contentShape(Rectangle())
        }
        .buttonStyle(TidexPressStyle())
        .disabled(!isEditable)
        .accessibilityIdentifier("event-reminder-row-\(index)")
      }
    }
  }

  private var addReminderButton: some View {
    Button {
      prepareForAddingTime()
    } label: {
      HStack(spacing: Spacing.xs) {
        Image(systemName: "plus.circle.fill")
          .font(.tidexBody)
          .foregroundStyle(Color.tidexBlueText)
          .accessibilityHidden(true)

        Text(.notificationsRemindersAddTime)
          .font(.tidexLabel)
          .foregroundStyle(Color.tidexBlueText)
      }
      .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
      .contentShape(Rectangle())
    }
    .buttonStyle(TidexPressStyle())
  }

  private func defaultAnchorTime() -> Date {
    let calendar = Calendar.gregorianCurrent
    let baseDate = Date()
    return calendar.date(bySettingHour: 9, minute: 0, second: 0, of: baseDate) ?? baseDate
  }

  private func prepareForAddingTime() {
    editingTimeIndex = nil
    if isAllDay {
      pickerDaysBefore = 0
      pickerAnchorTime = anchorTime ?? defaultAnchorTime()
    } else {
      pickerHours = 1
      pickerMinutes = 0
    }
    showTimePickerSheet = true
  }

  private func prepareForEditingTime(_ minutes: Int) {
    editingTimeIndex = sortedReminderTimes.firstIndex(of: minutes)
    if isAllDay {
      pickerDaysBefore = max(0, min(2, minutes / 1_440))
      pickerAnchorTime = anchorTime ?? defaultAnchorTime()
    } else {
      pickerHours = minutes / 60
      pickerMinutes = minutes % 60
    }
    showTimePickerSheet = true
  }

  private func savePickerTime() {
    let totalMinutes: Int
    if isAllDay {
      totalMinutes = pickerDaysBefore * 1_440
    } else {
      totalMinutes = (pickerHours * 60) + pickerMinutes
      guard totalMinutes >= 1 else { return }
    }

    var updated = sortedReminderTimes
    if let editingTimeIndex {
      updated.remove(at: editingTimeIndex)
    }

    // All-day reminders share one time of day, which can change while the day stays the same.
    if isAllDay { anchorTime = pickerAnchorTime }

    guard !updated.contains(totalMinutes) else {
      showTimePickerSheet = false
      return
    }

    updated.append(totalMinutes)
    reminderTimes = LocalEvent.normalizedReminderMinutes(updated)

    showTimePickerSheet = false
  }

  private func reminderLabel(for minutes: Int) -> String {
    if isAllDay {
      return ReminderOffsetFormatter.localizedAllDayEventReminder(
        minutesBefore: minutes,
        anchorTime: anchorTime
      )
    }
    return ReminderOffsetFormatter.localizedString(for: minutes)
  }

  private func deleteCurrentReminderTime() {
    guard let editingTimeIndex else { return }

    var updated = sortedReminderTimes
    updated.remove(at: editingTimeIndex)
    reminderTimes = LocalEvent.normalizedReminderMinutes(updated)

    if updated.isEmpty {
      anchorTime = nil
    }

    showTimePickerSheet = false
  }
}
