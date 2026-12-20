import AVFoundation
import CoreMedia
import UniformTypeIdentifiers

enum Probe {
  static func run(uri: String, allowNetwork: Bool) async throws -> MediaInfo {
    if let image = try await ImageSource.resolve(uri, allowNetwork: allowNetwork) {
      return try ImageSource.probe(uri: uri, image: image)
    }
    let source = try await SourceResolver.resolve(uri, allowNetwork: allowNetwork)
    let asset = source.asset

    let videoTracks: [AVAssetTrack]
    let duration: CMTime
    let size: CGSize, transform: CGAffineTransform, frameRate: Float, formats: [CMFormatDescription]
    do {
      videoTracks = try await asset.loadTracks(withMediaType: .video)
      duration = try await asset.load(.duration)
      guard let track = videoTracks.first else { throw montraError(.unsupportedFormat, "no video track") }
      (size, transform, frameRate, formats) = try await track.load(
        .naturalSize, .preferredTransform, .nominalFrameRate, .formatDescriptions)
    } catch {
      throw montraError(orWrap: error, as: .unsupportedFormat, "cannot read media")
    }
    let track = videoTracks[0]
    // Some environments (the simulator) read ProRes metadata yet decode no frame of it.
    if let format = formats.first, (try? await track.load(.isDecodable)) == false {
      throw montraError(.unsupportedFormat, "no decoder for \(codecName(format)) on this device")
    }
    if let format = formats.first, let profile = h264ProfileWithoutDecoder(format) {
      throw montraError(.unsupportedFormat, "no decoder for h264 \(profile) on this device")
    }
    let hasAudio = !((try? await asset.loadTracks(withMediaType: .audio)) ?? []).isEmpty

    try await ensureSamplesReadable(asset: asset, track: track, duration: duration)

    let rotation = rotationDegrees(transform)
    let swap = rotation == 90 || rotation == 270
    let format = formats.first
    return MediaInfo(
      uri: uri,
      kind: .video,
      durationMs: (duration.seconds * 1000).rounded(),
      width: Double(size.width),
      height: Double(size.height),
      uprightWidth: Double(swap ? size.height : size.width),
      uprightHeight: Double(swap ? size.width : size.height),
      rotation: Double(rotation),
      fps: Double(frameRate),
      videoCodec: format.map(codecName) ?? "unknown",
      hasAudio: hasAudio,
      isHDR: format.map(isHDR) ?? false,
      fileSize: Double(source.fileSize),
      mimeType: mimeType(for: source.fileExtension))
  }

  // A file whose index is intact but whose media data is cut off (a partial download) loads tracks
  // and duration fine. Reading the final samples without decoding catches it cheaply.
  private static func ensureSamplesReadable(asset: AVAsset, track: AVAssetTrack, duration: CMTime) async throws {
    let reader: AVAssetReader
    do {
      reader = try AVAssetReader(asset: asset)
    } catch {
      throw montraError(.unsupportedFormat, "cannot read media: \(error.localizedDescription)")
    }
    // The video track can end before the asset (longer audio); check the video's own end.
    let videoEnd = (try? await track.load(.timeRange).end) ?? duration
    let tail = CMTime(seconds: max(0, videoEnd.seconds - 0.5), preferredTimescale: 600)
    reader.timeRange = CMTimeRange(start: tail, end: videoEnd)
    let output = AVAssetReaderTrackOutput(track: track, outputSettings: nil)
    output.alwaysCopiesSampleData = false
    reader.add(output)
    guard reader.startReading() else {
      throw montraError(.unsupportedFormat, "media data unreadable: \(reader.error?.localizedDescription ?? "unknown")")
    }
    var samples = 0
    var lastSampleEnd = CMTime.zero
    while let buffer = output.copyNextSampleBuffer() {
      // Without output settings the reader hands out buffers backed lazily by the file; touching the last
      // byte forces the read, so data cut off from the file fails here.
      guard let data = CMSampleBufferGetDataBuffer(buffer), CMBlockBufferGetDataLength(data) > 0 else { continue }
      var byte: UInt8 = 0
      guard CMBlockBufferCopyDataBytes(data, atOffset: CMBlockBufferGetDataLength(data) - 1, dataLength: 1,
                                       destination: &byte) == kCMBlockBufferNoErr else {
        throw montraError(.unsupportedFormat, "media data is truncated or corrupt")
      }
      samples += 1
      let end = CMTimeAdd(CMSampleBufferGetPresentationTimeStamp(buffer), CMSampleBufferGetDuration(buffer))
      if end.isNumeric, end > lastSampleEnd { lastSampleEnd = end }
    }
    // A reader whose data runs out early just stops, so also require the samples to reach the end.
    let reachedEnd = lastSampleEnd.seconds >= videoEnd.seconds - 0.1
    if reader.status == .failed || samples == 0 || !reachedEnd {
      throw montraError(.unsupportedFormat, "media data is truncated or corrupt")
    }
  }

  static func rotationDegrees(_ t: CGAffineTransform) -> Int {
    let degrees = Int((atan2(t.b, t.a) * 180 / .pi).rounded())
    return ((degrees % 360) + 360) % 360
  }

  // iOS decodes the Baseline, Main and High H.264 profiles only. Lossless x264 output is High 4:4:4 even at 4:2:0.
  private static func h264ProfileWithoutDecoder(_ format: CMFormatDescription) -> String? {
    guard CMFormatDescriptionGetMediaSubType(format) == kCMVideoCodecType_H264,
      let atoms = CMFormatDescriptionGetExtension(
        format, extensionKey: kCMFormatDescriptionExtension_SampleDescriptionExtensionAtoms) as? [String: Any],
      let avcC = atoms["avcC"] as? Data, avcC.count > 1
    else { return nil }
    switch avcC[avcC.startIndex + 1] {
    case 110: return "High 10"
    case 122: return "High 4:2:2"
    case 44, 244: return "High 4:4:4"
    default: return nil
    }
  }

  private static func codecName(_ format: CMFormatDescription) -> String {
    switch CMFormatDescriptionGetMediaSubType(format) {
    case kCMVideoCodecType_H264: return "h264"
    case kCMVideoCodecType_HEVC, kCMVideoCodecType_HEVCWithAlpha: return "hevc"
    case kCMVideoCodecType_AppleProRes422, kCMVideoCodecType_AppleProRes422HQ, kCMVideoCodecType_AppleProRes422LT,
      kCMVideoCodecType_AppleProRes422Proxy, kCMVideoCodecType_AppleProRes4444, kCMVideoCodecType_AppleProRes4444XQ:
      return "prores"
    case kCMVideoCodecType_MPEG4Video: return "mpeg4"
    case kCMVideoCodecType_VP9: return "vp9"
    case kCMVideoCodecType_AV1: return "av1"
    case kCMVideoCodecType_JPEG: return "mjpeg"
    default:
      let code = CMFormatDescriptionGetMediaSubType(format).bigEndian
      return withUnsafeBytes(of: code) { String(decoding: $0, as: UTF8.self) }.lowercased()
    }
  }

  static func isHDR(_ format: CMFormatDescription) -> Bool {
    guard let transfer = CMFormatDescriptionGetExtension(
      format, extensionKey: kCMFormatDescriptionExtension_TransferFunction) as? String else { return false }
    return transfer == (kCMFormatDescriptionTransferFunction_ITU_R_2100_HLG as String)
      || transfer == (kCMFormatDescriptionTransferFunction_SMPTE_ST_2084_PQ as String)
  }

  private static func mimeType(for ext: String?) -> String {
    guard let ext, let type = UTType(filenameExtension: ext), let mime = type.preferredMIMEType else {
      return "video/mp4"
    }
    return mime
  }
}
