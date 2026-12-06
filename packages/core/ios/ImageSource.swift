import ImageIO
import Photos
import UniformTypeIdentifiers

struct ResolvedImage {
  let source: CGImageSource
  let fileSize: Int64
  let mimeType: String
}

enum ImageSource {
  // nil when the uri is not a still image, so callers fall through to the video path.
  static func resolve(_ uri: String, allowNetwork: Bool) async throws -> ResolvedImage? {
    if uri.hasPrefix("ph://") {
      let asset = try SourceResolver.photoAsset(String(uri.dropFirst("ph://".count)))
      guard asset.mediaType == .image else { return nil }
      return try await resolvePhotoLibrary(asset, allowNetwork: allowNetwork)
    }
    guard let url = SourceResolver.fileURL(uri),
      UTType(filenameExtension: url.pathExtension)?.conforms(to: .image) == true
    else { return nil }
    guard FileManager.default.fileExists(atPath: url.path) else {
      throw montraError(.sourceNotFound, "no file at \(url.path)")
    }
    let size = (try? FileManager.default.attributesOfItem(atPath: url.path)[.size] as? Int64) ?? 0
    guard let source = CGImageSourceCreateWithURL(url as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary)
    else { throw montraError(.unsupportedFormat, "cannot read image") }
    return try make(source, fileSize: size)
  }

  private static func resolvePhotoLibrary(_ asset: PHAsset, allowNetwork: Bool) async throws -> ResolvedImage {
    let options = PHImageRequestOptions()
    options.isNetworkAccessAllowed = allowNetwork
    options.version = .current
    options.deliveryMode = .highQualityFormat
    let data: Data = try await withCheckedThrowingContinuation { continuation in
      PHImageManager.default().requestImageDataAndOrientation(for: asset, options: options) { data, _, _, info in
        if let data {
          continuation.resume(returning: data)
        } else if (info?[PHImageResultIsInCloudKey] as? Bool) == true {
          continuation.resume(throwing: montraError(.icloudDownloadFailed, allowNetwork
            ? "iCloud download failed"
            : "asset is only in iCloud; pass allowNetwork to download it"))
        } else {
          let underlying = (info?[PHImageErrorKey] as? Error)?.localizedDescription ?? "unknown"
          continuation.resume(throwing: montraError(.unsupportedFormat, "photo library returned no image: \(underlying)"))
        }
      }
    }
    guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary)
    else { throw montraError(.unsupportedFormat, "cannot read image") }
    return try make(source, fileSize: Int64(data.count))
  }

  private static func make(_ source: CGImageSource, fileSize: Int64) throws -> ResolvedImage {
    guard CGImageSourceGetCount(source) > 0, let type = CGImageSourceGetType(source) else {
      throw montraError(.unsupportedFormat, "cannot read image")
    }
    let mime = UTType(type as String)?.preferredMIMEType ?? "application/octet-stream"
    return ResolvedImage(source: source, fileSize: fileSize, mimeType: mime)
  }

  // EXIF orientation → clockwise quarter-turns of its rotation part (mirrored ones keep theirs: 2→0, 4→180, 5→90, 7→270).
  static func rotation(orientation: Int) -> Int {
    switch orientation {
    case 3, 4: return 180
    case 5, 6: return 90
    case 7, 8: return 270
    default: return 0
    }
  }

  static func probe(uri: String, image: ResolvedImage) throws -> MediaInfo {
    guard let properties = CGImageSourceCopyPropertiesAtIndex(image.source, 0, nil) as? [CFString: Any],
      let width = properties[kCGImagePropertyPixelWidth] as? Int,
      let height = properties[kCGImagePropertyPixelHeight] as? Int, width > 0, height > 0
    else { throw montraError(.unsupportedFormat, "cannot read image") }
    let rotation = rotation(orientation: properties[kCGImagePropertyOrientation] as? Int ?? 1)
    let swap = rotation == 90 || rotation == 270
    return MediaInfo(
      uri: uri,
      kind: .image,
      durationMs: 0,
      width: Double(width),
      height: Double(height),
      uprightWidth: Double(swap ? height : width),
      uprightHeight: Double(swap ? width : height),
      rotation: Double(rotation),
      fps: 0,
      videoCodec: "",
      hasAudio: false,
      isHDR: false,
      fileSize: Double(image.fileSize),
      mimeType: image.mimeType)
  }
}
