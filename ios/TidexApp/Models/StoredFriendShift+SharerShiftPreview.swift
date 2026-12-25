// MARK: - Factory from SharerShiftPreview

extension StoredFriendShift {
  static func from(
    preview: SharerShiftPreview,
    currencySymbol: String?
  ) -> StoredFriendShift? {
    guard let shift = preview.shift else { return nil }

    return StoredFriendShift(
      sharerId: preview.sharerId,
      shiftId: shift.id,
      shiftDate: shift.shift_date,
      startTime: shift.start_time,
      endTime: shift.end_time,
      gross: shift.computed.gross,
      currencySymbol: currencySymbol,
      showEarnings: preview.showEarnings,
      status: preview.status?.rawValue,
      ownerTimeZone: preview.ownerTimeZone
    )
  }
}
