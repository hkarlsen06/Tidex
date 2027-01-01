import SwiftUI

struct TariffSourceDetails: View {
  let version: TariffVersion

  var body: some View {
    DisclosureGroup {
      VStack(alignment: .leading, spacing: Spacing.sm) {
        if let note = version.coverageNote, !note.isEmpty {
          Text(verbatim: note)
            .font(.tidexFootnote)
            .foregroundStyle(Color.tidexTextSecondary)
        }
        if let date = Date.fromISODateString(version.legalEffectiveDate ?? version.effective_date) {
          let formattedDate = date.formatted(.dateTime.day().month().year().locale(.appLocale))
          Text(
            "\(String(localized: .tariffPublishedDate)) \(formattedDate)"
          )
          .font(.tidexFootnote)
          .foregroundStyle(Color.tidexTextSecondary)
        }
        if let source = version.sourceURL {
          Link(destination: source) {
            Label(.tariffSource, systemImage: "arrow.up.right")
              .font(.tidexFootnote)
          }
          .foregroundStyle(Color.tidexBlueText)
        }
      }
      .padding(.top, Spacing.xs)
    } label: {
      Text(.tariffAboutAgreement)
        .font(.tidexFootnote)
    }
    .tint(.tidexBlueText)
    .frame(maxWidth: .infinity, alignment: .leading)
    .labelInset(CornerRadius.lg)
  }
}

struct TariffCalculationCoverage: View {
  let overtime: OvertimeConfig

  private var coverage: LocalizedStringResource {
    guard let config = overtime.runtimeEnabledConfig else { return .tariffOvertimeManual }
    return config.dailyThresholdHours == nil ? .tariffOvertimeWeekly : .tariffOvertimeWeeklyAndDaily
  }

  var body: some View {
    Text(coverage)
      .font(.tidexFootnote)
      .foregroundStyle(Color.tidexTextSecondary)
      .frame(maxWidth: .infinity, alignment: .leading)
      .labelInset(CornerRadius.lg)
      .accessibilityIdentifier("tariff.calculation-coverage")
  }
}
