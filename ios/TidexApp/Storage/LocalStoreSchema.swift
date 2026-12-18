import Foundation
import SwiftData

/// Matches the unversioned schema shipped before migration planning.
internal enum SchemaV1: VersionedSchema {
  internal static let versionIdentifier = Schema.Version(1, 0, 0)

  internal static var models: [any PersistentModel.Type] {
    [
      SchemaV1.LocalJob.self,
      LocalUserShift.self,
      LocalEvent.self,
      LocalRecurringShift.self,
      SchemaV1.LocalWageSnapshot.self,
      LocalPayrollAdjustment.self,
      LocalUserSettings.self,
      LocalNotificationPreferences.self,
      LocalSyncState.self,
      LocalSharedShift.self,
      LocalSharer.self,
      LocalShiftPreview.self,
      LocalSharedShiftFetchRecord.self,
      LocalPendingFriendComposerDraft.self,
      LocalThread.self,
      LocalThreadState.self,
      LocalThreadFeedPlacement.self,
      LocalMessage.self,
      LocalMessageAttachment.self,
      LocalMessageReaction.self,
      LocalFriendMessagingSyncState.self,
    ]
  }
}

internal enum SchemaV2: VersionedSchema {
  internal static let versionIdentifier = Schema.Version(2, 0, 0)

  internal static var models: [any PersistentModel.Type] {
    [SchemaV2.LocalJob.self] + SchemaV1.models.filter { $0 != SchemaV1.LocalJob.self }
  }
}

/// Adds `LocalJob.payPeriodHistoryJSON`.
internal enum SchemaV3: VersionedSchema {
  internal static let versionIdentifier = Schema.Version(3, 0, 0)

  internal static var models: [any PersistentModel.Type] {
    [LocalJob.self] + SchemaV2.models.filter { $0 != SchemaV2.LocalJob.self }
  }
}

/// Adds `LocalWageSnapshot.breakOffsetMinutes`.
internal enum SchemaV4: VersionedSchema {
  internal static let versionIdentifier = Schema.Version(4, 0, 0)

  internal static var models: [any PersistentModel.Type] {
    [SchemaV4.LocalWageSnapshot.self]
      + SchemaV3.models.filter { $0 != SchemaV1.LocalWageSnapshot.self }
  }
}

/// Adds `LocalWageSnapshot.wageAddition`.
internal enum SchemaV5: VersionedSchema {
  internal static let versionIdentifier = Schema.Version(5, 0, 0)

  internal static var models: [any PersistentModel.Type] {
    [LocalWageSnapshot.self] + SchemaV4.models.filter { $0 != SchemaV4.LocalWageSnapshot.self }
  }
}

internal enum LocalStoreMigrationPlan: SchemaMigrationPlan {
  internal static var schemas: [any VersionedSchema.Type] {
    [SchemaV1.self, SchemaV2.self, SchemaV3.self, SchemaV4.self, SchemaV5.self]
  }

  internal static var stages: [MigrationStage] {
    [
      .lightweight(fromVersion: SchemaV1.self, toVersion: SchemaV2.self),
      .lightweight(fromVersion: SchemaV2.self, toVersion: SchemaV3.self),
      .lightweight(fromVersion: SchemaV3.self, toVersion: SchemaV4.self),
      .lightweight(fromVersion: SchemaV4.self, toVersion: SchemaV5.self),
    ]
  }
}

extension SchemaV1 {
  /// `LocalJob` as released in schema 1. Keep it frozen.
  @Model
  internal final class LocalJob {
    @Attribute(.unique) internal var id: String
    internal var userId: String
    internal var name: String
    internal var color: String?
    internal var currency: String = "kr"
    internal var isDefault: Bool
    internal var sortOrder: Int
    internal var payrollDay: Int?
    internal var halfTaxMonth: Int?
    internal var payPeriodJSON: String?
    internal var monthlyGoal: Int?
    internal var archivedAt: Date?
    internal var deletedAt: Date?
    internal var createdAt: Date?
    internal var serverUpdatedAt: Date
    internal var serverRevision: Int64
    internal var syncStatusRaw: String
    internal var dirtyFields: Data
    internal var lastSyncedSnapshot: Data
    internal var localUpdatedAt: Date
    internal var conflictServerSnapshot: Data?

    internal init(
      id: String, userId: String, name: String, isDefault: Bool, sortOrder: Int,
      payrollDay: Int?, serverUpdatedAt: Date, serverRevision: Int64, syncStatusRaw: String,
      dirtyFields: Data, lastSyncedSnapshot: Data, localUpdatedAt: Date
    ) {
      self.id = id
      self.userId = userId
      self.name = name
      self.isDefault = isDefault
      self.sortOrder = sortOrder
      self.payrollDay = payrollDay
      self.serverUpdatedAt = serverUpdatedAt
      self.serverRevision = serverRevision
      self.syncStatusRaw = syncStatusRaw
      self.dirtyFields = dirtyFields
      self.lastSyncedSnapshot = lastSyncedSnapshot
      self.localUpdatedAt = localUpdatedAt
    }
  }
}

extension SchemaV2 {
  /// `LocalJob` as released in schema 2. Keep it frozen.
  @Model
  internal final class LocalJob {
    @Attribute(.unique) internal var id: String
    internal var userId: String
    internal var name: String
    internal var color: String?
    internal var currency: String = "kr"
    internal var isDefault: Bool
    internal var sortOrder: Int
    internal var payrollDay: Int?
    internal var halfTaxMonth: Int?
    internal var payPeriodJSON: String?
    internal var paydayHistoryJSON: String?
    internal var monthlyGoal: Int?
    internal var archivedAt: Date?
    internal var deletedAt: Date?
    internal var createdAt: Date?
    internal var serverUpdatedAt: Date
    internal var serverRevision: Int64
    internal var syncStatusRaw: String
    internal var dirtyFields: Data
    internal var lastSyncedSnapshot: Data
    internal var localUpdatedAt: Date
    internal var conflictServerSnapshot: Data?

    internal init(
      id: String, userId: String, name: String, isDefault: Bool, sortOrder: Int,
      payrollDay: Int?, serverUpdatedAt: Date, serverRevision: Int64, syncStatusRaw: String,
      dirtyFields: Data, lastSyncedSnapshot: Data, localUpdatedAt: Date
    ) {
      self.id = id
      self.userId = userId
      self.name = name
      self.isDefault = isDefault
      self.sortOrder = sortOrder
      self.payrollDay = payrollDay
      self.serverUpdatedAt = serverUpdatedAt
      self.serverRevision = serverRevision
      self.syncStatusRaw = syncStatusRaw
      self.dirtyFields = dirtyFields
      self.lastSyncedSnapshot = lastSyncedSnapshot
      self.localUpdatedAt = localUpdatedAt
    }
  }
}

extension SchemaV1 {
  /// `LocalWageSnapshot` as released in schemas 1 to 3. Keep it frozen.
  @Model
  internal final class LocalWageSnapshot {
    @Attribute(.unique) internal var id: String
    internal var userId: String
    internal var jobId: String?
    internal var fromDate: Date?
    internal var hourlyWage: Double
    internal var wageLevel: Int?
    internal var tariffTypeId: String?
    internal var supplements: Data
    internal var overtime: Data =
      (try? kCanonicalJSONEncoder.encode(OvertimeConfig.disabled)) ?? Data()
    internal var taxEnabled: Bool?
    internal var taxPercentage: Double?
    internal var breakEnabled: Bool?
    internal var breakMethod: String?
    internal var breakThresholdHours: Double?
    internal var breakDeductionMinutes: Int?
    internal var serverUpdatedAt: Date
    internal var serverRevision: Int64
    internal var serverDeletedAt: Date?
    internal var syncStatusRaw: String
    internal var dirtyFields: Data
    internal var lastSyncedSnapshot: Data
    internal var localUpdatedAt: Date
    internal var conflictServerSnapshot: Data?

    internal init(
      id: String, userId: String, hourlyWage: Double, supplements: Data, serverUpdatedAt: Date,
      serverRevision: Int64, syncStatusRaw: String, dirtyFields: Data, lastSyncedSnapshot: Data,
      localUpdatedAt: Date
    ) {
      self.id = id
      self.userId = userId
      self.hourlyWage = hourlyWage
      self.supplements = supplements
      self.serverUpdatedAt = serverUpdatedAt
      self.serverRevision = serverRevision
      self.syncStatusRaw = syncStatusRaw
      self.dirtyFields = dirtyFields
      self.lastSyncedSnapshot = lastSyncedSnapshot
      self.localUpdatedAt = localUpdatedAt
    }
  }
}

extension SchemaV4 {
  /// `LocalWageSnapshot` as released in schema 4. Keep it frozen.
  @Model
  internal final class LocalWageSnapshot {
    @Attribute(.unique) internal var id: String
    internal var userId: String
    internal var jobId: String?
    internal var fromDate: Date?
    internal var hourlyWage: Double
    internal var wageLevel: Int?
    internal var tariffTypeId: String?
    internal var supplements: Data
    internal var overtime: Data =
      (try? kCanonicalJSONEncoder.encode(OvertimeConfig.disabled)) ?? Data()
    internal var taxEnabled: Bool?
    internal var taxPercentage: Double?
    internal var breakEnabled: Bool?
    internal var breakMethod: String?
    internal var breakThresholdHours: Double?
    internal var breakDeductionMinutes: Int?
    internal var breakOffsetMinutes: Int?
    internal var serverUpdatedAt: Date
    internal var serverRevision: Int64
    internal var serverDeletedAt: Date?
    internal var syncStatusRaw: String
    internal var dirtyFields: Data
    internal var lastSyncedSnapshot: Data
    internal var localUpdatedAt: Date
    internal var conflictServerSnapshot: Data?

    internal init(
      id: String, userId: String, hourlyWage: Double, supplements: Data, serverUpdatedAt: Date,
      serverRevision: Int64, syncStatusRaw: String, dirtyFields: Data, lastSyncedSnapshot: Data,
      localUpdatedAt: Date
    ) {
      self.id = id
      self.userId = userId
      self.hourlyWage = hourlyWage
      self.supplements = supplements
      self.serverUpdatedAt = serverUpdatedAt
      self.serverRevision = serverRevision
      self.syncStatusRaw = syncStatusRaw
      self.dirtyFields = dirtyFields
      self.lastSyncedSnapshot = lastSyncedSnapshot
      self.localUpdatedAt = localUpdatedAt
    }
  }
}
