import Foundation

/// One line in the "What changed?" checklist. An agreement job picks a pay grade, and the
/// agreement sets the supplements, so one line covers both.
enum PayChangeItem: Hashable {
  case wage, payGrade, supplements, overtime, tax, breaks

  static func items(usesAgreement: Bool) -> [PayChangeItem] {
    usesAgreement
      ? [.payGrade, .overtime, .tax, .breaks]
      : [.wage, .supplements, .overtime, .tax, .breaks]
  }

  static func usesAgreement(_ snapshot: WageSnapshot?, currency: String) -> Bool {
    guard let level = snapshot?.wage_level else { return false }
    return WageEditorDraft.offersAgreements(currency: currency, existing: level)
  }

  init(_ section: WageSnapshotEditorSection, usesAgreement: Bool) {
    switch section {
    case .wage, .supplements:
      self = usesAgreement ? .payGrade : section == .wage ? .wage : .supplements
    case .overtime: self = .overtime
    case .tax: self = .tax
    case .breaks: self = .breaks
    }
  }

  var sections: Set<WageSnapshotEditorSection> {
    switch self {
    case .wage: [.wage]
    case .payGrade: [.wage, .supplements]
    case .supplements: [.supplements]
    case .overtime: [.overtime]
    case .tax: [.tax]
    case .breaks: [.breaks]
    }
  }

  var title: LocalizedStringResource {
    switch self {
    case .wage: .settingsPayReviewHourlyWage
    case .payGrade: .settingsPayChangePayGrade
    case .supplements: .settingsPayEditorSupplementsTitle
    case .overtime: .settingsPayEditorOvertimeTitle
    case .tax: .settingsPayEditorTaxTitle
    case .breaks: .settingsPayEditorBreakTitle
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
    }
  }
}
