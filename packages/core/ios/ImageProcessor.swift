import CoreImage
import ImageIO
import UniformTypeIdentifiers

// Decodes only as many pixels as the output needs (ImageIO thumbnail with the EXIF orientation applied), frames
// it like a video frame and encodes it fresh, so no source metadata (orientation, GPS) reaches the output.
enum ImageProcessor {
  private static let context = CIContext(options: [.cacheIntermediates: false])

  static func type(of format: ImageFormat) -> UTType {
    switch format {
    case .jpeg: return .jpeg
    case .png: return .png
    case .heic: return .heic
    case .webp: return .webP
    }
  }

  static let writableFormats: [ImageFormat] = {
    let writable = (CGImageDestinationCopyTypeIdentifiers() as? [String]) ?? []
    // WebP is decode-only on iOS even where ImageIO lists it.
    return [.jpeg, .png, .heic].filter { writable.contains(type(of: $0).identifier) }
  }()

  static func run(_ request: ImageRequest) async throws -> ImageResult {
    do {
      return try await runUnwrapped(request)
    } catch {
      throw montraError(orWrap: error, as: .encoderFailed, "image processing failed")
    }
  }

  // Upright, at maxPixelSize on the longest side, with its origin at zero.
  private static func decode(_ source: CGImageSource, maxPixelSize: Int, longest: Int) throws -> CIImage {
    if maxPixelSize < longest {
      let options: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceShouldCacheImmediately: true,
        kCGImageSourceThumbnailMaxPixelSize: maxPixelSize,
      ]
      guard let thumbnail = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
        throw montraError(.unsupportedFormat, "cannot decode image")
      }
      return CIImage(cgImage: thumbnail)
    }
    // At full size the thumbnail path scrambles the tiles of a rotated grid HEIC (an iPhone photo
    // taken upright), so decode as stored and orient here.
    guard let full = CGImageSourceCreateImageAtIndex(
      source, 0, [kCGImageSourceShouldCacheImmediately: true] as CFDictionary)
    else { throw montraError(.unsupportedFormat, "cannot decode image") }
    let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
    let raw = properties?[kCGImagePropertyOrientation] as? UInt32 ?? 1
    let oriented = CIImage(cgImage: full).oriented(CGImagePropertyOrientation(rawValue: raw) ?? .up)
    return oriented.transformed(
      by: CGAffineTransform(translationX: -oriented.extent.origin.x, y: -oriented.extent.origin.y))
  }

  private static func runUnwrapped(_ request: ImageRequest) async throws -> ImageResult {
    guard writableFormats.contains(request.format) else {
      throw montraError(.unsupportedOutputFormat, "this device cannot encode \(request.format.stringValue)")
    }
    guard let image = try await ImageSource.resolve(request.uri, allowNetwork: false) else {
      throw montraError(.unsupportedFormat, "not an image")
    }
    let info = try ImageSource.probe(uri: request.uri, image: image)

    // Decode at output scale: a 48 MP source for a 1080 px output never exists in memory at full size.
    let quarter = request.rotation == 90 || request.rotation == 270
    let scale = request.width / (quarter ? request.cropHeight : request.cropWidth)
    let longest = max(info.uprightWidth, info.uprightHeight)
    let decoded = try decode(
      image.source, maxPixelSize: Int(min(longest, (longest * scale).rounded(.up))), longest: Int(longest))

    let fx = Double(decoded.extent.width) / info.uprightWidth
    let fy = Double(decoded.extent.height) / info.uprightHeight
    let size = CGSize(width: request.width, height: request.height)
    var output = Framing.apply(
      decoded,
      crop: CGRect(
        x: request.cropX * fx, y: request.cropY * fy, width: request.cropWidth * fx, height: request.cropHeight * fy),
      rotation: request.rotation, flipH: request.flipH, flipV: request.flipV, size: size,
      straighten: request.straighten)
    output = ColorAdjust.apply(output, request.colorMatrix)
    // Formats without alpha would otherwise turn transparent pixels black.
    if request.format == .jpeg || request.format == .heic {
      output = output.composited(over: CIImage(color: .white).cropped(to: CGRect(origin: .zero, size: size)))
    }
    guard let rendered = context.createCGImage(
      output, from: CGRect(origin: .zero, size: size), format: .RGBA8,
      colorSpace: CGColorSpace(name: CGColorSpace.sRGB))
    else { throw montraError(.encoderFailed, "cannot render image") }

    try ExportFiles.ensureFreeSpace(bytes: Int64(request.width * request.height * 4))
    let type = type(of: request.format)
    let (partial, name) = try ExportFiles.partialURL(extension: type.preferredFilenameExtension ?? "img")
    defer { try? FileManager.default.removeItem(at: partial) }
    guard let destination = CGImageDestinationCreateWithURL(partial as CFURL, type.identifier as CFString, 1, nil)
    else { throw montraError(.unsupportedOutputFormat, "cannot encode \(request.format.stringValue)") }
    CGImageDestinationAddImage(
      destination, rendered, [kCGImageDestinationLossyCompressionQuality: request.quality] as CFDictionary)
    guard CGImageDestinationFinalize(destination) else { throw montraError(.encoderFailed, "image encoding failed") }

    let url = try Paths.directory("exports").appendingPathComponent(name)
    try FileManager.default.moveItem(at: partial, to: url)
    let fileSize = (try? FileManager.default.attributesOfItem(atPath: url.path)[.size] as? Int64) ?? 0
    return ImageResult(
      uri: url.absoluteString, width: request.width, height: request.height, fileSize: Double(fileSize),
      format: request.format)
  }
}
