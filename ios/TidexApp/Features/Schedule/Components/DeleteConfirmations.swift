import SwiftUI

/// Asks before a shift or an event is deleted, on Home and Shifts. A shift from a pattern is
/// removed from that one day only, and the question says so.
struct DeleteConfirmations: ViewModifier {
  @Binding var asksAboutShift: Bool
  @Binding var shift: ShiftWithComputations?
  let deleteShift: (ShiftWithComputations) async -> Void
  @Binding var asksAboutEvent: Bool
  @Binding var event: EventRow?
  let deleteEvent: (EventRow) async -> Void

  func body(content: Content) -> some View {
    content
      .alert(
        shift?.isVirtual == true
          ? String(localized: .shiftsExcludeConfirmTitle)
          : String(localized: .shiftsDeleteConfirmTitle),
        isPresented: $asksAboutShift,
        presenting: shift
      ) { asked in
        Button(String(localized: .commonCancel), role: .cancel) {
          shift = nil
        }
        Button(
          asked.isVirtual
            ? String(localized: .shiftsExcludeButton)
            : String(localized: .shiftsDeleteButton),
          role: .destructive
        ) {
          Task { await deleteShift(asked) }
        }
      } message: { asked in
        Text(asked.isVirtual ? .shiftsExcludeConfirmMessage : .shiftsDeleteConfirmMessage)
      }
      .alert(
        String(localized: .eventsDeleteConfirmTitle),
        isPresented: $asksAboutEvent,
        presenting: event
      ) { asked in
        Button(String(localized: .commonCancel), role: .cancel) {
          event = nil
        }
        Button(String(localized: .eventsDeleteButton), role: .destructive) {
          Task { await deleteEvent(asked) }
        }
      } message: { _ in
        Text(.eventsDeleteConfirmMessage)
      }
  }
}
