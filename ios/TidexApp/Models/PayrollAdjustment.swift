import Foundation

enum PayrollAdjustmentCategory: String, Codable, CaseIterable {
  case retroPay = "retro_pay"
  case bonus
  case correction
  case other

  var title: String {
    switch self {
    case .retroPay: String(localized: .dashboardPayrollDetailsAdjustmentRetroPay)
    case .bonus: String(localized: .dashboardPayrollDetailsAdjustmentBonus)
    case .correction: String(localized: .dashboardPayrollDetailsAdjustmentCorrection)
    case .other: String(localized: .dashboardPayrollDetailsAdjustmentOther)
    }
  }
}

enum PayrollAdjustmentTaxTreatment: String, Codable, CaseIterable {
  case grossTaxable = "gross_taxable"
  case netManual = "net_manual"
  case excludedFromTaxEstimate = "excluded_from_tax_estimate"

  var title: String {
    switch self {
    case .grossTaxable: String(localized: .dashboardPayrollDetailsAdjustmentGrossTaxable)
    case .netManual: String(localized: .dashboardPayrollDetailsAdjustmentNetManual)
    case .excludedFromTaxEstimate:
      String(localized: .dashboardPayrollDetailsAdjustmentExcludedFromTax)
    }
  }
}

struct PayrollAdjustment: Codable, Identifiable, Equatable {
  let id: String
  let user_id: String
  let job_id: String?
  let amount: Double
  let currency: String
  let category: PayrollAdjustmentCategory
  let tax_treatment: PayrollAdjustmentTaxTreatment
  let description: String
  let note: String?
  let curated_note: String?
  let curated_description: String?
  let curated_link: String?
  let curated_link_title: String?
  let earned_from_date: String?
  let earned_to_date: String?
  let payout_date: String
  let created_at: String?
  let updated_at: String?
  let revision: Int64?
  let deleted_at: String?

  var isDeleted: Bool {
    deleted_at != nil
  }
}

struct PayrollAdjustmentTotals: Equatable {
  let gross: Double
  let net: Double
  let taxEnabled: Bool

  internal static var zero: Self {
    Self(gross: 0, net: 0, taxEnabled: false)
  }
}
