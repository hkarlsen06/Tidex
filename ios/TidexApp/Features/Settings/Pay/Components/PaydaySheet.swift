import SwiftUI

/// The job's payday. Monthly pay picks a day of the month. Pay every two weeks sets its
/// paydays with the pay period.
struct PaydaySheet: View {
  let jobId: String?
  let payrollDay: Int
  let payPeriod: PayPeriod
  let onUpdatePayrollDay: (Int) -> Void
  let onUpdatePayPeriod: (PayPeriod) async -> Void
  let onClose: () -> Void

  @State private var selectedDay: Int

  init(
    jobId: String?, payrollDay: Int, payPeriod: PayPeriod,
    onUpdatePayrollDay: @escaping (Int) -> Void,
    onUpdatePayPeriod: @escaping (PayPeriod) async -> Void,
    onClose: @escaping () -> Void
  ) {
    self.jobId = jobId
    self.payrollDay = payrollDay
    self.payPeriod = payPeriod
    self.onUpdatePayrollDay = onUpdatePayrollDay
    self.onUpdatePayPeriod = onUpdatePayPeriod
    self.onClose = onClose
    _selectedDay = State(initialValue: payrollDay)
  }

  var body: some View {
    NavigationStack {
      ScrollView {
        Group {
          if payPeriod.isBiweekly {
            PaySettingsSection(title: nil) {
              PayPeriodSettingsSection(
                jobId: jobId, payPeriod: payPeriod, payrollDay: payrollDay,
                onUpdate: onUpdatePayPeriod)
            }
          } else {
            PaySettingsSection(
              title: nil,
              footer: payPeriod.isCalendarMonth ? Text(.settingsPayGlobalPayrollDayHelper) : nil
            ) {
              PayrollDayPickerRow(selection: $selectedDay)
                .onChange(of: selectedDay) { _, day in onUpdatePayrollDay(day) }
            }
          }
        }
        .padding(Spacing.md)
        .adaptiveContentWidth()
      }
      .background(Color.tidexBackground)
      .navigationTitle(String(localized: .settingsPayCurrentPayday))
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .confirmationAction) {
          Button(String(localized: .commonDone), action: onClose)
        }
      }
    }
    .presentationDetents([.medium, .large])
  }
}
