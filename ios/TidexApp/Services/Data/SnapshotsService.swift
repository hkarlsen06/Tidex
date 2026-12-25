import Foundation

enum SnapshotsService {
  /// Finds the wage snapshot that applies on an ISO date (YYYY-MM-DD).
  nonisolated static func snapshotForDate(_ date: String, from snapshots: [WageSnapshot])
    -> WageSnapshot?
  {
    SharingComputeCore.snapshotForDate(date, from: snapshots, effectiveFrom: \.from_date)
  }
}
