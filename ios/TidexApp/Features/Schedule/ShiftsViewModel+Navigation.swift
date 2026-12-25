import Foundation

extension ShiftsViewModel {

  // MARK: - Memory Management

  func handleMemoryWarning() {
    kScheduleLogger.warning(
      "⚠️ Memory warning received - clearing month cache (\(self.monthCache.count) entries)"
    )
    monthCache.removeAll()
    cancelPrefetchTasks()
  }

  // MARK: - Deep Linking

  /// Evict least recently used cache entries if over limit
  func evictCacheIfNeeded() {
    guard monthCache.count > Self.maxCacheSize else {
      return
    }

    let sortedKeys = monthCache.keys.sorted { key1, key2 in
      guard let entry1 = monthCache[key1], let entry2 = monthCache[key2] else {
        return false
      }
      return entry1.lastAccessed < entry2.lastAccessed
    }

    // Remove oldest entries until we're under the limit
    let entriesToRemove = monthCache.count - Self.maxCacheSize
    for i in 0..<entriesToRemove {
      let key = sortedKeys[i]
      monthCache.removeValue(forKey: key)
      kScheduleLogger.info("🗑️ Evicted cache entry: \(key)")
    }
  }

  // MARK: - Month Navigation

  func goToPreviousMonth() {
    monthContext.goToPreviousMonth()
  }

  func goToNextMonth() {
    monthContext.goToNextMonth()
  }
}
