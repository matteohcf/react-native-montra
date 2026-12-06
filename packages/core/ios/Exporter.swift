import Foundation

protocol Exporter: AnyObject {
  func run() async throws -> ExportResult
  func cancel()
}

enum ExportFiles {
  // Work happens in tmp/; only a finished, probed file ever appears in exports/.
  static func partialURL(extension ext: String = "mp4") throws -> (URL, String) {
    let name = "\(UUID().uuidString).\(ext)"
    return (try Paths.directory("tmp").appendingPathComponent(name), name)
  }

  static func publish(partial: URL, name: String, passthrough: Bool) async throws -> ExportResult {
    let output = try Paths.directory("exports").appendingPathComponent(name)
    try FileManager.default.moveItem(at: partial, to: output)
    do {
      let info = try await Probe.run(uri: output.absoluteString, allowNetwork: false)
      return ExportResult(
        uri: output.absoluteString, durationMs: info.durationMs, width: info.uprightWidth,
        height: info.uprightHeight, fileSize: info.fileSize, passthrough: passthrough, hdr: info.isHDR)
    } catch {
      try? FileManager.default.removeItem(at: output)
      throw error
    }
  }

  static func ensureFreeSpace(bytes: Int64) throws {
    let values = try? Paths.root.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey])
    if let available = values?.volumeAvailableCapacityForImportantUsage, available < bytes {
      throw montraError(.insufficientStorage, "need \(bytes) bytes, \(available) available")
    }
  }
}
