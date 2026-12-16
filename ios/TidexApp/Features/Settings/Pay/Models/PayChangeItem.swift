import Foundation

/// One part of a job's pay that can change. An agreement job picks a pay grade, and the
/// agreement sets the supplements, so one item covers both. Payday and pay period change per
/// pay period, the others from a date.
enum PayChangeItem: Hashable, CaseIterable {
  case wage, payGrade, supplements, overtime, tax, breaks, payday, payPeriod

  /// The items the "What changed?" checklist offers. Two-weekly pay has its own paydays.
  static func items(usesAgreement: Bool, paidBiweekly: Bool = false) -> [PayChangeItem] {
    let pay: [PayChangeItem] =
      usesAgreement
      ? [.payGrade, .overtime, .tax, .breaks]
      : [.wage, .supplements, .overtime, .tax, .breaks]
    return pay + (paidBiweekly ? [.payPeriod] : [.payday, .payPeriod])
  }

  static func usesAgreement(_ snapshot: WageSnapshot?, currency: String) -> Bool {
    guard let level = snapshot?.wage_level else { return false }
    return WageEditorDraft.offersAgreements(currency: currency, existing: level)
  }

  /// The item a change to this part edits. On an agreement the pay grade sets the wage and the
  /// supplements, and two-weekly pay sets its paydays with the period.
  func changing(usesAgreement: Bool, paidBiweekly: Bool) -> PayChangeItem {
    switch self {
    case .wage, .supplements: usesAgreement ? .payGrade : self
    case .payday: paidBiweekly ? .payPeriod : self
    default: self
    }
  }

  var sections: Set<WageSnapshotEditorSection> {
    switch self {
    case .wage: [.wage]
    case .payGrade: [.wage, .supplements, .localSupplements]
    case .supplements: [.supplements, .localSupplements]
    case .overtime: [.overtime]
    case .tax: [.tax]
    case .breaks: [.breaks]
    case .payday, .payPeriod: []
    }
  }

  var changesPayout: Bool { self == .payday || self == .payPeriod }

  var title: LocalizedStringResource {
    switch self {
    case .wage: .settingsPayReviewHourlyWage
    case .payGrade: .settingsPayChangePayGrade
    case .supplements: .settingsPayEditorSupplementsTitle
    case .overtime: .settingsPayEditorOvertimeTitle
    case .tax: .settingsPayEditorTaxTitle
    case .breaks: .settingsPayEditorBreakTitle
    case .payday: .settingsPayCurrentPayday
    case .payPeriod: .settingsPayPeriodTitle
    }
  }

  var accessibilityID: String {
    switch self {
    case .wage: "wage"
    case .payGrade: "pay-grade"
    case .supplements: "supplements"
    case .overtime: "overtime"
    case .tax: "tax"
    case .breaks: "breaks"
    case .payday: "payday"
    case .payPeriod: "pay-period"
    }
  }
}

extension Set where Element == PayChangeItem {
  var sections: Set<WageSnapshotEditorSection> {
    reduce(into: []) { $0.formUnion($1.sections) }
  }
}
