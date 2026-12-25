import Foundation
import SwiftData
import os.log

private let logger = Logger(subsystem: "com.tidex.app", category: "EventsRepository")

/// Local-first repository for private events.
@MainActor
final class EventsRepository {
  static let shared = EventsRepository()

  private let localStore: LocalStore
  private let syncCoordinator: SyncCoordinator
  private let eventReminderScheduler: EventReminderScheduler

  private init(
    localStore: LocalStore? = nil,
    syncCoordinator: SyncCoordinator? = nil,
    eventReminderScheduler: EventReminderScheduler? = nil
  ) {
    self.localStore = localStore ?? LocalStore.shared
    self.syncCoordinator = syncCoordinator ?? SyncCoordinator.shared
    self.eventReminderScheduler = eventReminderScheduler ?? .shared
  }

  private func triggerSync(userId: String) {
    Task {
      _ = await syncCoordinator.sync(reason: .localChange, userId: userId)
    }
  }

  func getEventsOffMain(
    for userId: String,
    startDate: Date,
    endDate: Date
  ) async -> [EventRow] {
    await localStore.storeActor.fetchEvents(userId: userId, startDate: startDate, endDate: endDate)
  }

  func getAllEventsOffMain(for userId: String) async -> [EventRow] {
    await localStore.storeActor.fetchAllEvents(userId: userId)
  }

  // swiftlint:disable:next function_parameter_count
  func createEvent(
    eventId: String? = nil,
    userId: String,
    startDate: Date,
    endDate: Date,
    isAllDay: Bool,
    startTime: String?,
    endTime: String?,
    note: String,
    notificationMinutesArray: [Int]? = nil,
    notificationAnchorTime: String? = nil
  ) async throws -> EventRow {
    let createdEvent = try await localStore.storeActor.createEvent(
      id: eventId,
      userId: userId,
      startDate: startDate,
      endDate: endDate,
      isAllDay: isAllDay,
      startTime: startTime,
      endTime: endTime,
      note: note,
      notificationMinutesArray: notificationMinutesArray,
      notificationAnchorTime: notificationAnchorTime
    )

    logger.info("Created new local event: \(createdEvent.id)")
    Task {
      await eventReminderScheduler.scheduleReminder(for: createdEvent)
    }
    triggerSync(userId: userId)
    return createdEvent
  }

  func updateEvent(
    id: String,
    startDate: Date? = nil,
    endDate: Date? = nil,
    isAllDay: Bool? = nil,
    startTime: String? = nil,
    endTime: String? = nil,
    note: String? = nil,
    notificationMinutesArray: [Int]? = nil,
    notificationAnchorTime: String? = nil
  ) async throws -> EventRow? {
    do {
      let updatedEvent = try await localStore.storeActor.updateEvent(
        id: id,
        startDate: startDate,
        endDate: endDate,
        isAllDay: isAllDay,
        startTime: startTime,
        endTime: endTime,
        note: note,
        notificationMinutesArray: notificationMinutesArray,
        notificationAnchorTime: notificationAnchorTime
      )

      logger.info("Updated local event: \(id)")
      Task {
        await eventReminderScheduler.scheduleReminder(for: updatedEvent)
      }
      if let userId = updatedEvent.user_id {
        triggerSync(userId: userId)
      }
      return updatedEvent
    } catch LocalStoreWriteError.notFound {
      logger.warning("Event not found for update: \(id)")
      return nil
    } catch {
      throw error
    }
  }

  func deleteEvent(id: String) async throws {
    let userId = try await localStore.storeActor.markEventPendingDelete(id: id)
    logger.info("Marked local event pending delete: \(id)")
    Task {
      await eventReminderScheduler.scheduleAllReminders(for: userId)
    }
    triggerSync(userId: userId)
  }
}
