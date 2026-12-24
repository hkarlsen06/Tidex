import Foundation

extension PayrollCardVariant {
  /// The payout as Home shows it. An adjustment entered in another currency than its job's gets a
  /// section of its own, and the card's amount counts only the card's currency.
  internal var splitByCurrency: PayrollCardVariant {
    guard jobBreakdowns.contains(where: { !$0.currencySections.isEmpty }) else {
      return self
    }
    let sections: [PayrollCardJobBreakdown] = jobBreakdowns.flatMap(\.sections)
    let shown: PayrollCurrencyTotal? = PayrollCurrencyTotal.byCurrency(sections)
      .first { $0.currency == currency }
    let taxEnabled: Bool = shown?.taxEnabled ?? false
    let gross: Double = shown?.gross ?? 0
    let net: Double = shown?.payout ?? 0
    return PayrollCardVariant(
      id: id,
      title: title,
      colorHex: colorHex,
      usesDefaultTitle: usesDefaultTitle,
      badges: badges,
      currency: currency,
      payoutDate: payoutDate,
      gross: gross,
      net: taxEnabled ? net : nil,
      tax: taxEnabled ? gross - net : nil,
      taxEnabled: taxEnabled,
      hasPayrollAdjustments: hasPayrollAdjustments,
      jobBreakdowns: sections
    )
  }
}
