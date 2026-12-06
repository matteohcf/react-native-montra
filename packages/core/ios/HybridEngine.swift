import Foundation
import NitroModules

class HybridEngine: HybridEngineSpec {
  override init() {
    super.init()
    _ = CacheStore.sweepTmpOnce
  }

  var version: String { "0.0.0" }

  var cacheDirectory: String { Paths.root.path }

  func probe(uri: String, allowNetwork: Bool) throws -> Promise<MediaInfo> {
    Promise.async { try await Probe.run(uri: uri, allowNetwork: allowNetwork) }
  }

  func thumbnails(
    uri: String, timesMs: [Double], maxSize: Double, onThumbnail: @escaping (Thumbnail) -> Void
  ) throws -> Promise<[Thumbnail]> {
    Promise.async {
      try await Thumbnails.generate(
        uri: uri, request: .init(timesMs: timesMs, maxSize: Int(maxSize), exact: false), onThumbnail: onThumbnail)
    }
  }

  func frameAt(uri: String, timeMs: Double, maxSize: Double) throws -> Promise<Thumbnail> {
    Promise.async {
      let request = Thumbnails.Request(timesMs: [timeMs], maxSize: Int(maxSize), exact: true)
      guard let frame = try await Thumbnails.generate(uri: uri, request: request, onThumbnail: nil).first else {
        throw montraError(.unsupportedFormat, "no frame at \(timeMs) ms")
      }
      return frame
    }
  }

  func createPassthroughSession(request: PassthroughRequest) throws -> (any HybridExportSessionSpec) {
    HybridExportSession { PassthroughExporter(request: request, onProgress: $0) }
  }

  func createTranscodeSession(request: TranscodeRequest) throws -> (any HybridExportSessionSpec) {
    HybridExportSession { Transcoder(request: request, onProgress: $0) }
  }

  func processImage(request: ImageRequest) throws -> Promise<ImageResult> {
    Promise.async { try await ImageProcessor.run(request) }
  }

  func capabilities() throws -> Capabilities {
    EncoderSupport.current
  }

  func cacheSize() throws -> Promise<CacheSize> {
    Promise.async { CacheStore.size() }
  }

  func clearCache(scope: CacheScope) throws -> Promise<Void> {
    Promise.async { CacheStore.clear(scope) }
  }

  func removeFile(uri: String) throws -> Promise<Void> {
    Promise.async {
      let url = (URL(string: uri)?.isFileURL == true ? URL(string: uri)! : URL(fileURLWithPath: uri)).standardizedFileURL
      let root = Paths.root.standardizedFileURL.path + "/"
      guard url.path.hasPrefix(root) else { throw montraError(.invalidArgument, "only files inside the Montra cache can be removed") }
      try? FileManager.default.removeItem(at: url)
    }
  }

  func configureCache(config: CacheConfig) throws -> Promise<Void> {
    Promise.async { CacheStore.configure(config) }
  }
}
