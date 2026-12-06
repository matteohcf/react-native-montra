import AVFoundation
import CryptoKit
import ImageIO
import UniformTypeIdentifiers

enum Thumbnails {
  struct Request {
    let timesMs: [Double]
    let maxSize: Int
    let exact: Bool
  }

  static func generate(uri: String, request: Request, onThumbnail: ((Thumbnail) -> Void)?) async throws -> [Thumbnail] {
    let source = try await SourceResolver.resolve(uri, allowNetwork: false)
    let directory = Paths.root.appendingPathComponent("thumbs/\(cacheKey(uri: uri, source: source))", isDirectory: true)
    return try await CacheStore.using(directory) {
      let results = try await generate(source: source, directory: directory, request: request, onThumbnail: onThumbnail)
      // Pure cache hits add nothing, so they skip the walk over the whole cache.
      if results.contains(where: { !$0.cached }) { CacheStore.evictThumbs() }
      return results
    }
  }

  private static func generate(
    source: ResolvedSource, directory: URL, request: Request, onThumbnail: ((Thumbnail) -> Void)?
  ) async throws -> [Thumbnail] {
    let suffix = request.exact ? "x" : "f"
    let cachedFiles = (try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []

    var results = [Double: Thumbnail]()
    var missing = [Double]()
    for time in Set(request.timesMs.map { $0.rounded() }) {
      // File name: <requestedMs>_<maxSize>_<f|x>_<actualMs>.jpg. The actual time is only known after decoding.
      let prefix = "\(Int(time))_\(request.maxSize)_\(suffix)_"
      if let name = cachedFiles.first(where: { $0.hasPrefix(prefix) && $0.hasSuffix(".jpg") }),
         let thumbnail = cachedThumbnail(directory.appendingPathComponent(name), requested: time, prefix: prefix) {
        results[time] = thumbnail
        onThumbnail?(thumbnail)
      } else {
        missing.append(time)
      }
    }

    if !missing.isEmpty {
      let decoded = try await decode(
        asset: source.asset, timesMs: missing.sorted(), request: request, directory: directory, suffix: suffix,
        onThumbnail: onThumbnail)
      results.merge(decoded) { _, new in new }
    }
    return request.timesMs.compactMap { results[$0.rounded()] }
  }

  private static func decode(
    asset: AVAsset, timesMs: [Double], request: Request, directory: URL, suffix: String,
    onThumbnail: ((Thumbnail) -> Void)?
  ) async throws -> [Double: Thumbnail] {
    let duration: CMTime
    let frameDuration: CMTime
    do {
      duration = try await asset.load(.duration)
      let track = try await asset.loadTracks(withMediaType: .video).first
      let fps = try await track?.load(.nominalFrameRate) ?? 30
      frameDuration = CMTime(seconds: 1 / Double(fps > 0 ? fps : 30), preferredTimescale: 600)
    } catch {
      throw montraError(.unsupportedFormat, "cannot read media: \(error.localizedDescription)")
    }
    let lastFrame = CMTimeMaximum(.zero, CMTimeSubtract(duration, frameDuration))

    let tolerance = request.exact ? .zero : frameDuration
    let makeGenerator = { (composition: AVVideoComposition?) -> AVAssetImageGenerator in
      let generator = AVAssetImageGenerator(asset: asset)
      generator.appliesPreferredTrackTransform = true
      generator.maximumSize = CGSize(width: request.maxSize, height: request.maxSize)
      generator.requestedTimeToleranceBefore = tolerance
      generator.requestedTimeToleranceAfter = tolerance
      generator.videoComposition = composition
      return generator
    }

    let requests = timesMs.map { ms in (CMTimeMinimum(CMTime(value: CMTimeValue(ms), timescale: 1000), lastFrame), ms) }
    // Requests that clamp to the same last frame share one decode.
    var uniqueTimes = [NSValue]()
    for (time, _) in requests where !uniqueTimes.contains(where: { CMTimeCompare($0.timeValue, time) == 0 }) {
      uniqueTimes.append(NSValue(time: time))
    }

    let write = { (requested: CMTime, image: CGImage, actual: CMTime) throws -> [Double: Thumbnail] in
      var written = [Double: Thumbnail]()
      let actualMs = (actual.seconds * 1000).rounded()
      for (time, requestedMs) in requests where CMTimeCompare(time, requested) == 0 {
        let url = directory.appendingPathComponent("\(Int(requestedMs))_\(request.maxSize)_\(suffix)_\(Int(actualMs)).jpg")
        try writeJPEG(image, to: url, quality: request.exact ? 0.9 : 0.8)
        let thumbnail = Thumbnail(
          requestedTimeMs: requestedMs, actualTimeMs: actualMs, uri: url.absoluteString,
          width: Double(image.width), height: Double(image.height), cached: false)
        written[requestedMs] = thumbnail
        onThumbnail?(thumbnail)
      }
      return written
    }

    let first = try await run(makeGenerator(nil), times: uniqueTimes, write: write)
    var results = first.results
    if !first.failed.isEmpty {
      // Decoding through Core Image succeeds where the plain generator cannot, e.g. HDR10 (PQ) on the iOS Simulator.
      let retry = try await run(makeGenerator(AVVideoComposition(propertiesOf: asset)), times: first.failed, write: write)
      if !retry.failed.isEmpty {
        throw montraError(.unsupportedFormat, "cannot decode frame: \(retry.error?.localizedDescription ?? "unknown")")
      }
      results.merge(retry.results) { _, new in new }
    }
    return results
  }

  // Decodes `times`; frames that fail to decode come back in `failed`, with the first decode error.
  private static func run(
    _ generator: AVAssetImageGenerator, times: [NSValue],
    write: @escaping (CMTime, CGImage, CMTime) throws -> [Double: Thumbnail]
  ) async throws -> (results: [Double: Thumbnail], failed: [NSValue], error: Error?) {
    // The generator cancels outstanding requests when released; keep it alive until all of them complete.
    defer { withExtendedLifetime(generator) {} }
    return try await withCheckedThrowingContinuation { continuation in
      var results = [Double: Thumbnail]()
      var failed = [NSValue]()
      var decodeError: Error?
      var writeError: Error?
      var remaining = times.count
      generator.generateCGImagesAsynchronously(forTimes: times) { requested, image, actual, result, error in
        defer {
          remaining -= 1
          if remaining == 0 {
            if let writeError { continuation.resume(throwing: writeError) }
            else { continuation.resume(returning: (results, failed, decodeError)) }
          }
        }
        guard writeError == nil else { return }
        guard result == .succeeded, let image else {
          failed.append(NSValue(time: requested))
          if decodeError == nil {
            decodeError = error ?? NSError(domain: "Montra", code: 0, userInfo: [NSLocalizedDescriptionKey: "unknown"])
          }
          return
        }
        do {
          results.merge(try write(requested, image, actual)) { _, new in new }
        } catch {
          writeError = error
        }
      }
    }
  }

  private static func cachedThumbnail(_ url: URL, requested: Double, prefix: String) -> Thumbnail? {
    let actualText = url.deletingPathExtension().lastPathComponent.dropFirst(prefix.count)
    guard let actual = Double(actualText),
          let source = CGImageSourceCreateWithURL(url as CFURL, nil),
          let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
          let width = properties[kCGImagePropertyPixelWidth] as? Int,
          let height = properties[kCGImagePropertyPixelHeight] as? Int
    else { return nil }
    CacheStore.touch(url)
    return Thumbnail(
      requestedTimeMs: requested, actualTimeMs: actual, uri: url.absoluteString, width: Double(width),
      height: Double(height), cached: true)
  }

  private static func writeJPEG(_ image: CGImage, to url: URL, quality: Double) throws {
    // Write then rename, so a crash mid-write never leaves a truncated file that later reads as cached.
    // Unique per writer: two calls for the same frame may decode it concurrently.
    let partial = url.appendingPathExtension("\(UUID().uuidString).part")
    guard let destination = CGImageDestinationCreateWithURL(partial as CFURL, UTType.jpeg.identifier as CFString, 1, nil)
    else { throw montraError(.insufficientStorage, "cannot create \(url.lastPathComponent)") }
    CGImageDestinationAddImage(destination, image, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
    guard CGImageDestinationFinalize(destination) else {
      throw montraError(.insufficientStorage, "cannot write \(url.lastPathComponent)")
    }
    do {
      _ = try FileManager.default.replaceItemAt(url, withItemAt: partial)
    } catch {
      try? FileManager.default.removeItem(at: partial)
      // Another writer finished the same frame first; its file is identical.
      guard FileManager.default.fileExists(atPath: url.path) else {
        throw montraError(.insufficientStorage, "cannot write \(url.lastPathComponent): \(error.localizedDescription)")
      }
    }
  }

  private static func cacheKey(uri: String, source: ResolvedSource) -> String {
    let digest = Insecure.SHA1.hash(data: Data("\(uri)|\(source.modifiedAt)|\(source.fileSize)".utf8))
    return digest.map { String(format: "%02x", $0) }.joined()
  }
}
