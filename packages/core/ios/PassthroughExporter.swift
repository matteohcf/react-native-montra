import AVFoundation

final class PassthroughExporter: Exporter {
  private let request: PassthroughRequest
  private let onProgress: (Double) -> Void
  private let lock = NSLock()
  private var session: AVAssetExportSession?
  private var cancelled = false

  init(request: PassthroughRequest, onProgress: @escaping (Double) -> Void) {
    self.request = request
    self.onProgress = onProgress
  }

  func cancel() {
    let session: AVAssetExportSession? = lock.withLock {
      cancelled = true
      return self.session
    }
    session?.cancelExport()
  }

  func run() async throws -> ExportResult {
    do {
      return try await runUnwrapped()
    } catch {
      throw montraError(orWrap: error, as: .encoderFailed, "passthrough export failed")
    }
  }

  private func runUnwrapped() async throws -> ExportResult {
    // Probing here, not only in TS, keeps the truncation check even when the caller supplies MediaInfo.
    _ = try await Probe.run(uri: request.uri, allowNetwork: false)
    let source = try await SourceResolver.resolve(request.uri, allowNetwork: false)
    let asset = source.asset
    // The asset's own duration: info.durationMs is rounded and can end past the last frame.
    let duration = try await asset.load(.duration)
    let range = CMTimeRange(
      start: CMTime(value: CMTimeValue(request.startMs), timescale: 1000),
      end: CMTimeMinimum(CMTime(value: CMTimeValue(request.endMs), timescale: 1000), duration))

    let estimated = Double(source.fileSize) * range.duration.seconds / max(duration.seconds, 0.001)
    try ExportFiles.ensureFreeSpace(bytes: Int64(estimated * 2))

    let input = request.muted ? try await videoOnly(asset) : asset
    guard let session = AVAssetExportSession(asset: input, presetName: AVAssetExportPresetPassthrough) else {
      throw montraError(.unsupportedFormat, "passthrough export not available for this source")
    }
    let (partial, name) = try ExportFiles.partialURL()
    session.outputURL = partial
    session.outputFileType = .mp4
    session.timeRange = range
    session.shouldOptimizeForNetworkUse = true

    let alreadyCancelled: Bool = lock.withLock {
      self.session = session
      return cancelled
    }
    if alreadyCancelled { throw montraError(.cancelled, "export cancelled") }

    defer { try? FileManager.default.removeItem(at: partial) }
    try await export(session)

    return try await ExportFiles.publish(partial: partial, name: name, passthrough: true)
  }

  private func export(_ session: AVAssetExportSession) async throws {
    // AVAssetExportSession has no progress callback on iOS 15-17; poll it.
    let timer = DispatchSource.makeTimerSource(queue: .global(qos: .utility))
    timer.schedule(deadline: .now(), repeating: .milliseconds(100))
    timer.setEventHandler { [onProgress] in onProgress(Double(session.progress)) }
    timer.resume()
    defer { timer.cancel() }

    await withCheckedContinuation { continuation in
      session.exportAsynchronously { continuation.resume() }
    }
    switch session.status {
    case .completed:
      return
    case .cancelled:
      throw montraError(.cancelled, "export cancelled")
    default:
      let error = session.error as NSError?
      if error?.code == AVError.diskFull.rawValue {
        throw montraError(.insufficientStorage, "disk full")
      }
      throw montraError(.encoderFailed, "passthrough export failed: \(error?.localizedDescription ?? "unknown")")
    }
  }

  // Removing audio means a composition with the video track only; the track's transform keeps rotation.
  private func videoOnly(_ asset: AVAsset) async throws -> AVAsset {
    guard let track = try await asset.loadTracks(withMediaType: .video).first else {
      throw montraError(.unsupportedFormat, "no video track")
    }
    let (timeRange, transform) = try await track.load(.timeRange, .preferredTransform)
    let composition = AVMutableComposition()
    guard let videoTrack = composition.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid)
    else { throw montraError(.unsupportedFormat, "cannot build composition") }
    try videoTrack.insertTimeRange(timeRange, of: track, at: .zero)
    videoTrack.preferredTransform = transform
    return composition
  }
}
