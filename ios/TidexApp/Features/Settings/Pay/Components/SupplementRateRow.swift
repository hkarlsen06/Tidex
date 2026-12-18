import SwiftUI

extension SupplementRate {
  var hasDetails: Bool {
    rule.dates != nil || rule.shiftStartDates != nil || rule.excludedDates != nil
      || rule.excludedShiftStartDates != nil || rule.shiftStartBefore != nil
  }

  var title: String {
    switch kind {
    case .holidayShift:
      return String(localized: .settingsPayEditorOvertimePublicHolidays)
    case .holidayEve:
      return String(localized: .settingsPaySupplementsHolidayEves)
    case .other:
      if let dates = rule.dates ?? rule.shiftStartDates {
        if SupplementRate.isHolidayCalendar(dates) {
          return String(localized: .settingsPayEditorOvertimePublicHolidays)
        }
        return String(localized: .settingsPaySupplementsDates)
      }
      return OnboardingSupplementRule(from: rule).spokenDaysDescription
    }
  }

  var subtitle: String {
    switch kind {
    case .holidayShift: return String(localized: .settingsPaySupplementsWholeShift)
    case .holidayEve: return String(localized: .settingsPaySupplementsFromTime(rule.from))
    case .other:
      if let before = rule.shiftStartBefore, rule.from == "00:00",
        ShiftCardFormatter.closingTime(rule.to) == "24:00"
      {
        return String(localized: .settingsPaySupplementsStartBefore(before))
      }
      return "\(rule.from)–\(ShiftCardFormatter.closingTime(rule.to))"
    }
  }
}

struct SupplementRateRow: View {
  enum Style {
    case admin, summary, agreement
  }

  let rate: SupplementRate
  let currency: String
  let style: Style
  @State private var showsDates = false

  private var value: String {
    OnboardingSupplementRule(from: rate.rule).valueDescription(
      locale: .appLocale, currency: currency)
  }

  var body: some View {
    Group {
      if style == .summary {
        PaySettingsSummaryRow(
          verbatim: rate.title, value: value, subtitle: rate.subtitle,
          action: rate.hasDetails ? { showsDates = true } : nil)
      } else if rate.hasDetails {
        Button {
          showsDates = true
        } label: {
          compactRow
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
      } else {
        compactRow
      }
    }
    .sheet(isPresented: $showsDates) {
      SupplementDatesSheet(rate: rate, value: value)
    }
  }

  private var compactRow: some View {
    TidexValueRow {
      VStack(alignment: .leading, spacing: Spacing.micro) {
        Text(rate.title)
          .font(style == .admin ? .tidexFootnote : .tidexLabel)
          .foregroundStyle(Color.tidexTextPrimary)
        Text(rate.subtitle)
          .font(style == .admin ? .tidexFootnote : .tidexCaptionRegular)
          .foregroundStyle(Color.tidexTextSecondary)
      }
    } value: {
      HStack(spacing: Spacing.xxs) {
        Text(value)
          .font(style == .admin ? .tidexFootnoteStrong : .tidexLabelStrong)
          .foregroundStyle(Color.tidexBlueText)
        if rate.hasDetails {
          Image(systemName: "chevron.forward")
            .font(.tidexCaption)
            .foregroundStyle(Color.tidexTextMuted)
            .accessibilityHidden(true)
        }
      }
    }
    .accessibilityElement(children: .combine)
  }
}

private struct SupplementDatesSheet: View {
  let rate: SupplementRate
  let value: String
  @Environment(\.dismiss) private var dismiss

  private var rule: SupplementRule { rate.rule }

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: Spacing.lg) {
          TidexValueRow {
            Text(rate.subtitle).font(.tidexBodyMedium)
          } value: {
            Text(value).font(.tidexBodyMedium).foregroundStyle(Color.tidexBlueText)
          }
          conditions
        }
        .foregroundStyle(Color.tidexTextPrimary)
        .padding(.vertical, Spacing.md)
        .tidexContainerMargins()
        .adaptiveContentWidth()
      }
      .background(Color.tidexBackground)
      .navigationTitle(rate.title)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .confirmationAction) {
          Button(String(localized: .commonDone)) { dismiss() }
        }
      }
    }
    .presentationDetents([.medium, .large])
  }

  @ViewBuilder private var conditions: some View {
    switch rate.kind {
    case .holidayShift:
      dates(rule.shiftStartDates, heading: .settingsPaySupplementsHolidayDetail)
    case .holidayEve:
      dates(rule.shiftStartDates, heading: .settingsPaySupplementsEveDetail(rule.from))
    case .other:
      if (rule.dates != nil || rule.shiftStartDates != nil) && Set(rule.days) != Set(1...7) {
        Text(OnboardingSupplementRule(from: rule).spokenDaysDescription)
      }
      if let before = rule.shiftStartBefore,
        rule.from != "00:00" || ShiftCardFormatter.closingTime(rule.to) != "24:00"
      {
        Text(.settingsPaySupplementsStartBefore(before))
      }
      dates(rule.shiftStartDates, heading: .settingsPaySupplementsStartDates)
      dates(rule.dates, heading: .settingsPaySupplementsWorkDates)
      dates(rule.excludedShiftStartDates, heading: .settingsPaySupplementsExcludedStarts)
      dates(rule.excludedDates, heading: .settingsPaySupplementsExcludedDates)
    }
  }

  @ViewBuilder
  private func dates(_ dates: [String]?, heading: LocalizedStringResource) -> some View {
    if let dates {
      let years = Dictionary(grouping: Set(dates).sorted()) { String($0.prefix(4)) }
      VStack(alignment: .leading, spacing: Spacing.sm) {
        Text(heading)
          .font(.tidexBody)
          .fixedSize(horizontal: false, vertical: true)
        ForEach(years.keys.sorted(), id: \.self) { year in
          VStack(alignment: .leading, spacing: Spacing.xxs) {
            Text(verbatim: year)
              .font(.tidexLabelStrong)
              .accessibilityAddTraits(.isHeader)
            Text((years[year] ?? []).map(Self.dateText).joined(separator: ", "))
              .font(.tidexFootnote)
              .foregroundStyle(Color.tidexTextSecondary)
              .fixedSize(horizontal: false, vertical: true)
          }
        }
      }
    }
  }

  private static func dateText(_ iso: String) -> String {
    Date.fromISODateString(iso)?.formatted(.dateTime.day().month(.abbreviated).locale(.appLocale))
      ?? iso
  }
}
