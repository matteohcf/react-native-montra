import AVFoundation
import Photos

struct ResolvedSource {
  let asset: AVAsset
  let fileSize: Int64
  // Seconds since 1970; with uri and fileSize it keys on-disk caches, so an edited source is not served stale.
  let modifiedAt: Double
  // Lowercased file extension when known; used for the MIME type.
  let fileExtension: String?
}

enum SourceResolver {
  static func resolve(_ uri: String, allowNetwork: Bool) async throws -> ResolvedSource {
    if uri.hasPrefix("ph://") {
      return try await resolvePhotoLibrary(String(uri.dropFirst("ph://".count)), allowNetwork: allowNetwork)
    }
    guard let url = fileURL(uri) else {
      throw montraError(.unsupportedFormat, "unsupported uri scheme: \(uri)")
    }
    // URL(string:) keeps percent-encoding in absoluteString but .path is decoded, which is what FileManager needs.
    guard FileManager.default.fileExists(atPath: url.path) else {
      throw montraError(.sourceNotFound, "no file at \(url.path)")
    }
    let attributes = try? FileManager.default.attributesOfItem(atPath: url.path)
    return ResolvedSource(
      asset: AVURLAsset(url: url),
      fileSize: (attributes?[.size] as? Int64) ?? 0,
      modifiedAt: (attributes?[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0,
      fileExtension: url.pathExtension.lowercased())
  }

  // Before iOS 17, URL(string:) rejects raw spaces and non-ASCII characters, which some pickers return unencoded.
  static func fileURL(_ uri: String) -> URL? {
    if let url = URL(string: uri), url.isFileURL { return url }
    guard uri.hasPrefix("file://") else { return nil }
    return URL(fileURLWithPath: String(uri.dropFirst("file://".count)))
  }

  static func photoAsset(_ localIdentifier: String) throws -> PHAsset {
    let status = PHPhotoLibrary.authorizationStatus(for: .readWrite)
    guard status == .authorized || status == .limited else {
      throw montraError(.permissionDenied, "photo library access not granted")
    }
    guard let asset = PHAsset.fetchAssets(withLocalIdentifiers: [localIdentifier], options: nil).firstObject else {
      throw montraError(.sourceNotFound, "no photo library asset \(localIdentifier)")
    }
    return asset
  }

  private static func resolvePhotoLibrary(_ localIdentifier: String, allowNetwork: Bool) async throws -> ResolvedSource {
    let asset = try photoAsset(localIdentifier)
    let options = PHVideoRequestOptions()
    options.isNetworkAccessAllowed = allowNetwork
    options.version = .current
    options.deliveryMode = .highQualityFormat

    let avAsset: AVAsset = try await withCheckedThrowingContinuation { continuation in
      PHImageManager.default().requestAVAsset(forVideo: asset, options: options) { avAsset, _, info in
        if let avAsset {
          continuation.resume(returning: avAsset)
        } else if (info?[PHImageResultIsInCloudKey] as? Bool) == true {
          continuation.resume(throwing: montraError(.icloudDownloadFailed, allowNetwork
            ? "iCloud download failed"
            : "asset is only in iCloud; pass allowNetwork to download it"))
        } else {
          let underlying = (info?[PHImageErrorKey] as? Error)?.localizedDescription ?? "unknown"
          continuation.resume(throwing: montraError(.unsupportedFormat, "photo library returned no video: \(underlying)"))
        }
      }
    }
    let resource = PHAssetResource.assetResources(for: asset).first { $0.type == .video || $0.type == .fullSizeVideo }
    // fileSize is not public API but has been stable for years; 0 when unavailable.
    let size = (resource?.value(forKey: "fileSize") as? Int64) ?? 0
    let ext = (avAsset as? AVURLAsset)?.url.pathExtension.lowercased()
    return ResolvedSource(
      asset: avAsset, fileSize: size, modifiedAt: asset.modificationDate?.timeIntervalSince1970 ?? 0, fileExtension: ext)
  }
}
