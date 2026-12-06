import Foundation

// Owns <cache>/montra/{thumbs,tmp,exports}: sizes, clearing and the limits set by cache.configure.
enum CacheStore {
  private static let lock = NSLock()
  private static var config = CacheConfig(maxBytes: 100 * 1024 * 1024, maxAgeMs: 7 * 24 * 3600 * 1000, exportsMaxAgeMs: 0)
  // Thumbnail directories a running call reads or writes; eviction leaves them alone, so a call never loses the
  // files it is about to return.
  private static var inUse: [String: Int] = [:]

  // Leftovers of a crash or a killed app. Once per process: a JS reload must not delete a running export's file.
  static let sweepTmpOnce: Void = {
    // Only what existed before this process started: an export may already be writing in tmp.
    let started = Date()
    DispatchQueue.global(qos: .utility).async {
      for file in files(in: "tmp") where file.modified < started { try? FileManager.default.removeItem(at: file.url) }
    }
  }()

  static var current: CacheConfig { lock.withLock { config } }

  static func size() -> CacheSize {
    let thumbs = bytes(in: "thumbs"), exports = bytes(in: "exports"), tmp = bytes(in: "tmp")
    return CacheSize(thumbs: Double(thumbs), exports: Double(exports), tmp: Double(tmp), total: Double(thumbs + exports + tmp))
  }

  // Directories of running thumbnail calls are kept: their files are being written or about to be returned.
  static func clear(_ scope: CacheScope) {
    if scope != .exports { lock.withLock { removeContents(of: "thumbs", except: Set(inUse.keys)) } }
    if scope != .thumbs { removeContents(of: "exports", except: []) }
  }

  static func configure(_ next: CacheConfig) {
    lock.withLock { config = next }
    evictThumbs()
    sweepExports()
  }

  // Registers the directory before creating it, so an eviction running concurrently never sees it empty and idle.
  static func using<T>(_ directory: URL, _ body: () async throws -> T) async throws -> T {
    let key = directory.resolvingSymlinksInPath().path
    lock.withLock { inUse[key, default: 0] += 1 }
    defer {
      lock.withLock {
        inUse[key]! -= 1
        if inUse[key] == 0 { inUse[key] = nil }
      }
    }
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    return try await body()
  }

  // Marks a cache hit as recently used.
  static func touch(_ url: URL) {
    try? FileManager.default.setAttributes([.modificationDate: Date()], ofItemAtPath: url.path)
  }

  // Drops thumbnails unused for maxAgeMs, then the least recently used ones until the cache fits maxBytes.
  // Recency is the file's modification time, so there is no index file that could drift or corrupt.
  // Holds the lock throughout: a call starting meanwhile waits in using(), so its directory is never evicted.
  static func evictThumbs() {
    lock.lock()
    defer { lock.unlock() }
    let limits = config, busy = Set(inUse.keys)
    let cutoff = Date().addingTimeInterval(-limits.maxAgeMs / 1000)
    var total = Int64(0)
    var candidates: [(url: URL, size: Int64, modified: Date)] = []
    for file in files(in: "thumbs") {
      total += file.size
      if !busy.contains(file.url.deletingLastPathComponent().resolvingSymlinksInPath().path) { candidates.append(file) }
    }
    for file in candidates.sorted(by: { $0.modified < $1.modified }) {
      guard file.modified < cutoff || Double(total) > limits.maxBytes else { break }
      if (try? FileManager.default.removeItem(at: file.url)) != nil { total -= file.size }
    }
    removeEmptyDirectories(in: "thumbs", except: busy)
  }

  static func sweepExports() {
    let maxAge = current.exportsMaxAgeMs
    guard maxAge > 0 else { return }
    let cutoff = Date().addingTimeInterval(-maxAge / 1000)
    for file in files(in: "exports") where file.modified < cutoff { try? FileManager.default.removeItem(at: file.url) }
  }

  static func files(in name: String) -> [(url: URL, size: Int64, modified: Date)] {
    let root = Paths.root.appendingPathComponent(name, isDirectory: true)
    let keys: [URLResourceKey] = [.isRegularFileKey, .fileSizeKey, .contentModificationDateKey]
    guard let enumerator = FileManager.default.enumerator(at: root, includingPropertiesForKeys: keys) else { return [] }
    return enumerator.compactMap { item in
      guard let url = item as? URL, let values = try? url.resourceValues(forKeys: Set(keys)),
        values.isRegularFile == true
      else { return nil }
      return (url, Int64(values.fileSize ?? 0), values.contentModificationDate ?? .distantPast)
    }
  }

  private static func bytes(in name: String) -> Int64 {
    files(in: name).reduce(0) { $0 + $1.size }
  }

  private static func removeEmptyDirectories(in name: String, except busy: Set<String>) {
    let root = Paths.root.appendingPathComponent(name, isDirectory: true)
    for dir in (try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)) ?? []
    where !busy.contains(dir.resolvingSymlinksInPath().path)
      && ((try? FileManager.default.contentsOfDirectory(atPath: dir.path))?.isEmpty ?? false) {
      try? FileManager.default.removeItem(at: dir)
    }
  }

  private static func removeContents(of name: String, except busy: Set<String>) {
    let root = Paths.root.appendingPathComponent(name, isDirectory: true)
    for item in (try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)) ?? []
    where !busy.contains(item.resolvingSymlinksInPath().path) {
      try? FileManager.default.removeItem(at: item)
    }
  }
}
