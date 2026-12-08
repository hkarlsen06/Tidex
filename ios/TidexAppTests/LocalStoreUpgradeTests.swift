import CoreData
import CryptoKit
import SwiftData
import XCTest

@testable import Tidex

/// `LocalStoreSchemas/` holds one archived `NSManagedObjectModel` per schema that shipped to
/// people's phones. Every file in it must still open and keep every value.
@MainActor
internal final class LocalStoreUpgradeTests: XCTestCase {
  /// "Entity" or "Entity.attribute" that a schema change deletes from people's stores on purpose.
  private let droppedProperties: Set<String> = []

  /// Value that a deliberate transformation leaves in "Entity.attribute", instead of the seeded one.
  private let migratedValues: [String: NSObject] = [:]

  /// The scheme passes the source folder, because `#filePath` is rewritten to `/^src/...` in the
  /// builds that `scripts/xcode-test-agent.sh` makes.
  private static let schemaDirectory = URL(
    fileURLWithPath: ProcessInfo.processInfo.environment["TIDEX_IOS_SOURCE_ROOT"] ?? "/missing",
    isDirectory: true
  )
  .appendingPathComponent("TidexAppTests/LocalStoreSchemas", isDirectory: true)

  /// Seeded values by entity name, then attribute name.
  private typealias Sentinels = [String: [String: NSObject]]

  private struct RecordedSchema {
    let name: String
    let model: NSManagedObjectModel
  }

  private struct SeedError: Error, CustomStringConvertible {
    let description: String
  }

  internal override func setUpWithError() throws {
    #if !targetEnvironment(simulator)
      throw XCTSkip(
        "The recorded schemas are read from the source tree, which only a simulator reaches.")
    #endif
  }

  internal func testEveryRecordedSchemaUpgradesWithoutLosingAValue() throws {
    let fixtures = try recordedSchemas()
    XCTAssertFalse(fixtures.isEmpty, "No recorded schemas in \(Self.schemaDirectory.path)")
    let current = try currentModel()
    for fixture in fixtures {
      let url = try temporaryStoreURL()
      let seeded: Sentinels
      do {
        seeded = try seed(fixture.model, at: url)
      } catch {
        XCTFail("Could not seed schema \(fixture.name). \(error)")
        continue
      }
      var isUnavailable = false
      autoreleasepool {
        isUnavailable = LocalStore(configuration: ModelConfiguration(url: url)).isStorageUnavailable
      }
      guard !isUnavailable else {
        XCTFail(
          """
          Schema \(fixture.name) does not open. A required property without a default, a changed \
          type, or a rename without @Attribute(originalName:) stops the store opening, and people \
          see an empty app. So does editing a model class that earlier schemas share, unless a new \
          SchemaVn freezes the old class and the plan migrates to it. SwiftData said: \
          \(openError(at: url))
          """)
        continue
      }
      do {
        try verify(fixture, seeded: seeded, against: current, at: url)
      } catch {
        XCTFail("Could not read the upgraded store of schema \(fixture.name). \(error)")
      }
    }
  }

  internal func testCurrentSchemaIsRecorded() throws {
    let model = try currentModel()
    guard !FileManager.default.fileExists(atPath: fixtureURL(for: model).path) else { return }
    try FileManager.default.createDirectory(
      at: Self.schemaDirectory, withIntermediateDirectories: true)
    let url = fixtureURL(for: model)
    let archiver = NSKeyedArchiver(requiringSecureCoding: true)
    archiver.outputFormat = .binary
    archiver.encode(model, forKey: NSKeyedArchiveRootObjectKey)
    archiver.finishEncoding()
    try archiver.encodedData.write(to: url)
    XCTFail(
      """
      Recorded the current local store schema as \(url.lastPathComponent). Commit it: TestFlight \
      and App Store builds keep their store on people's phones, and later schemas must open it.
      """)
  }

  private func fixtureURL(for model: NSManagedObjectModel) -> URL {
    Self.schemaDirectory.appendingPathComponent(fileName(for: model))
  }

  private func currentModel() throws -> NSManagedObjectModel {
    let models = try XCTUnwrap(LocalStoreMigrationPlan.schemas.last).models
    return try XCTUnwrap(NSManagedObjectModel.makeManagedObjectModel(for: models))
  }

  private func fileName(for model: NSManagedObjectModel) -> String {
    var hasher = SHA256()
    for (name, hash) in model.entityVersionHashesByName.sorted(by: { $0.key < $1.key }) {
      hasher.update(data: Data(name.utf8))
      hasher.update(data: hash)
    }
    let digest = hasher.finalize().map { String(format: "%02x", $0) }.joined()
    return "\(digest.prefix(12)).plist"
  }

  private func recordedSchemas() throws -> [RecordedSchema] {
    let files = try FileManager.default.contentsOfDirectory(
      at: Self.schemaDirectory, includingPropertiesForKeys: nil
    )
    .filter { $0.pathExtension == "plist" }
    .sorted { $0.lastPathComponent < $1.lastPathComponent }
    return try files.map { file in
      let model = try NSKeyedUnarchiver.unarchivedObject(
        ofClass: NSManagedObjectModel.self, from: Data(contentsOf: file))
      return RecordedSchema(name: file.lastPathComponent, model: try XCTUnwrap(model))
    }
  }

  private func temporaryStoreURL() throws -> URL {
    let directory = FileManager.default.temporaryDirectory
      .appendingPathComponent(UUID().uuidString, isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    addTeardownBlock { try FileManager.default.removeItem(at: directory) }
    return directory.appendingPathComponent("default.store")
  }

  /// Writes one row per entity with a sentinel in every attribute. Returns the sentinels.
  private func seed(_ model: NSManagedObjectModel, at url: URL) throws -> Sentinels {
    let coordinator = NSPersistentStoreCoordinator(managedObjectModel: model)
    _ = try coordinator.addPersistentStore(type: .sqlite, at: url)
    let context = NSManagedObjectContext(concurrencyType: .mainQueueConcurrencyType)
    context.persistentStoreCoordinator = coordinator
    var seeded: Sentinels = [:]
    for entity in model.entities {
      let entityName = try XCTUnwrap(entity.name)
      guard entity.relationshipsByName.isEmpty else {
        throw SeedError(
          description: "\(entityName) has relationships. The seeder must learn them.")
      }
      let object = NSEntityDescription.insertNewObject(forEntityName: entityName, into: context)
      var values: [String: NSObject] = [:]
      for (index, attribute) in entity.attributesByName.sorted(by: { $0.key < $1.key })
        .enumerated()
      {
        let value = try sentinel(for: attribute.value, in: entityName, index: index + 1)
        object.setValue(value, forKey: attribute.key)
        values[attribute.key] = value
      }
      seeded[entityName] = values
    }
    try context.save()
    for store in coordinator.persistentStores {
      try coordinator.remove(store)
    }
    return seeded
  }

  // swiftlint:disable:next cyclomatic_complexity
  private func sentinel(
    for attribute: NSAttributeDescription, in entity: String, index: Int
  ) throws -> NSObject {
    let label = "\(entity).\(attribute.name)"
    switch attribute.attributeType {
    case .stringAttributeType:
      return label as NSString
    case .integer16AttributeType, .integer32AttributeType, .integer64AttributeType:
      return NSNumber(value: 100 + index)
    case .doubleAttributeType, .floatAttributeType:
      return NSNumber(value: Double(index) + 0.5)
    case .decimalAttributeType:
      return NSDecimalNumber(string: "\(index).25")
    case .booleanAttributeType:
      return NSNumber(value: true)
    case .dateAttributeType:
      return Date(timeIntervalSince1970: 1_700_000_000 + Double(index) * 86_400) as NSDate
    case .binaryDataAttributeType:
      return Data(label.utf8) as NSData
    case .UUIDAttributeType:
      return try XCTUnwrap(
        UUID(uuidString: String(format: "00000000-0000-4000-8000-%012d", index))) as NSUUID
    case .URIAttributeType:
      return try XCTUnwrap(URL(string: "https://example.com/\(entity)/\(attribute.name)")) as NSURL
    case .transformableAttributeType:
      return [7] as NSArray
    default:
      throw SeedError(
        description:
          "\(label) has attribute type \(attribute.attributeType.rawValue). The seeder must learn it."
      )
    }
  }

  private func openError(at url: URL) -> String {
    do {
      _ = try ModelContainer(
        for: Schema(versionedSchema: try XCTUnwrap(LocalStoreMigrationPlan.schemas.last)),
        migrationPlan: LocalStoreMigrationPlan.self,
        configurations: [ModelConfiguration(url: url)])
      return "no error when it opened again"
    } catch {
      return String(reflecting: error)
    }
  }

  private func verify(
    _ fixture: RecordedSchema, seeded: Sentinels,
    against current: NSManagedObjectModel, at url: URL
  ) throws {
    let coordinator = NSPersistentStoreCoordinator(managedObjectModel: current)
    _ = try coordinator.addPersistentStore(type: .sqlite, at: url)
    defer {
      for store in coordinator.persistentStores {
        try? coordinator.remove(store)
      }
    }
    let context = NSManagedObjectContext(concurrencyType: .mainQueueConcurrencyType)
    context.persistentStoreCoordinator = coordinator
    for (entityName, values) in seeded.sorted(by: { $0.key < $1.key })
    where !droppedProperties.contains(entityName) {
      guard
        let entity = current.entitiesByName[entityName]
          ?? current.entities.first(where: { $0.renamingIdentifier == entityName })
      else {
        XCTFail(
          """
          Entity \(entityName) from schema \(fixture.name) has nowhere to go. If people's copies \
          of it should be deleted, add "\(entityName)" to droppedProperties.
          """)
        continue
      }
      let rows = try context.fetch(NSFetchRequest<NSManagedObject>(entityName: entity.name ?? ""))
      guard rows.count == 1, let row = rows.first else {
        XCTFail(
          "\(entityName) from schema \(fixture.name) has \(rows.count) rows after the upgrade, not 1."
        )
        continue
      }
      verifyValues(values, of: entityName, in: row, from: fixture)
    }
  }

  private func verifyValues(
    _ values: [String: NSObject], of entityName: String, in row: NSManagedObject,
    from fixture: RecordedSchema
  ) {
    let attributes = row.entity.attributesByName
    for (attributeName, seededValue) in values.sorted(by: { $0.key < $1.key }) {
      let property = "\(entityName).\(attributeName)"
      guard !droppedProperties.contains(property) else { continue }
      guard
        let attribute = attributes[attributeName]
          ?? attributes.values.first(where: { $0.renamingIdentifier == attributeName })
      else {
        XCTFail(
          """
          \(property) from schema \(fixture.name) has nowhere to go. If you renamed it, add \
          @Attribute(originalName: "\(attributeName)"). If people's copies of it should be \
          deleted, add "\(property)" to droppedProperties.
          """)
        continue
      }
      let expected = migratedValues[property] ?? seededValue
      let actual = row.value(forKey: attribute.name) as? NSObject
      if actual != expected {
        XCTFail(
          """
          \(property) from schema \(fixture.name) was \(expected) and is now \
          \(String(describing: actual)) after the upgrade.
          """)
      }
    }
  }
}
