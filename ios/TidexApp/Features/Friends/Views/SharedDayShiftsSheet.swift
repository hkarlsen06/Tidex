import SwiftUI

/// A friend's shifts on one day, opened when the day has more than one.
struct SharedDayShiftsSheet<Row: View>: View {
  let shifts: [ShiftWithComputations]
  @Binding var measuredContentHeight: CGFloat
  @ViewBuilder let row: (ShiftWithComputations) -> Row

  @Environment(\.dismiss) private var dismiss

  private var sortedShifts: [ShiftWithComputations] {
    shifts.sorted { ($0.startTime, $0.id) < ($1.startTime, $1.id) }
  }

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(spacing: Spacing.sm) {
          ForEach(sortedShifts) { shift in
            row(shift)
          }
        }
        .padding(.vertical, Spacing.mlg)
        .contentMargins(for: .container, edges: .horizontal)
        .measureSheetContentHeight { measuredContentHeight = $0 }
      }
      .background(Color.tidexBackground)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarTrailing) {
          Button(String(localized: .commonDone)) {
            dismiss()
          }
          .font(.tidexButton)
          .foregroundStyle(Color.tidexBlueText)
        }
      }
    }
  }
}

struct SharedDayShifts: Identifiable {
  let id = UUID()
  let shifts: [ShiftWithComputations]
}
