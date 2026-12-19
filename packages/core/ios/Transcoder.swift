import AVFoundation
import CoreImage
import VideoToolbox

// Re-encodes a clip: AVAssetReader decodes through a Core Image video composition (crop, rotate, flip,
// scale from the TS RenderPlan) and AVAssetWriter encodes with explicit size, bitrate and codec, which
// AVAssetExportSession presets cannot do.
final class Transcoder: Exporter {
  private static let audioBitrate = 128_000

  private let request: TranscodeRequest
  private let onProgress: (Double) -> Void
  private let lock = NSLock()
  private var cancelled = false

  init(request: TranscodeRequest, onProgress: @escaping (Double) -> Void) {
    self.request = request
    self.onProgress = onProgress
  }

  private var isCancelled: Bool { lock.withLock { cancelled } }

  // Only raises a flag that the pumps check between samples. Reader and writer are cancelled by run()
  // once the pumps stopped: cancelReading during copyNextSampleBuffer crashes, and appending to a
  // cancelled writer raises an Objective-C exception.
  func cancel() {
    lock.withLock { cancelled = true }
  }

  func run() async throws -> ExportResult {
    do {
      return try await runUnwrapped()
    } catch {
      throw montraError(orWrap: error, as: .encoderFailed, "transcode failed")
    }
  }

  private func runUnwrapped() async throws -> ExportResult {
    // Probing here keeps the truncation check even when the caller supplies MediaInfo.
    let info = try await Probe.run(uri: request.uri, allowNetwork: false)
    let asset = try await SourceResolver.resolve(request.uri, allowNetwork: false).asset
    guard let videoTrack = try await asset.loadTracks(withMediaType: .video).first else {
      throw montraError(.unsupportedFormat, "no video track")
    }
    let audioTrack = request.muted ? nil : try await asset.loadTracks(withMediaType: .audio).first
    // The asset's own duration: info.durationMs is rounded and can end past the last frame, which the reader rejects.
    let duration = try await asset.load(.duration)
    let range = CMTimeRange(
      start: CMTime(value: CMTimeValue(request.startMs), timescale: 1000),
      end: CMTimeMinimum(CMTime(value: CMTimeValue(request.endMs), timescale: 1000), duration))
    // A speed other than 1 reads a composition of the trimmed range, scaled to the output duration.
    let (readAsset, readVideo, readAudio, readRange) = try await retimed(
      asset: asset, video: videoTrack, audio: audioTrack, range: range)
    let estimatedBytes = (request.videoBitrate + Double(Self.audioBitrate)) * readRange.duration.seconds / 8
    try ExportFiles.ensureFreeSpace(bytes: Int64(estimatedBytes * 2))

    let fps = max(1, info.fps > 0 ? info.fps : 30)
    // The shortest frame interval keeps every frame of a variable-frame-rate source; the average would drop
    // frames during bursts. At most one second, so a near-static recording still renders.
    let minFrameDuration = try await videoTrack.load(.minFrameDuration)
    let sourceFrameDuration =
      minFrameDuration.isValid && minFrameDuration.seconds > 0
      ? CMTimeMinimum(minFrameDuration, CMTime(value: 1, timescale: 1))
      : CMTime(value: 1, timescale: CMTimeScale(fps.rounded()))
    let reader = try AVAssetReader(asset: readAsset)
    reader.timeRange = readRange
    let videoOutput = AVAssetReaderVideoCompositionOutput(
      videoTracks: [readVideo],
      videoSettings: [
        kCVPixelBufferPixelFormatTypeKey as String: request.keepHDR
          ? kCVPixelFormatType_420YpCbCr10BiPlanarVideoRange : kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
      ])
    videoOutput.videoComposition = makeComposition(asset: readAsset, frameDuration: sourceFrameDuration)
    videoOutput.alwaysCopiesSampleData = false
    reader.add(videoOutput)

    var audio: (AVAssetReaderOutput, AVAssetWriterInput)?
    if let readAudio {
      audio = try await makeAudio(track: readAudio)
      reader.add(audio!.0)
    }

    let (partial, name) = try ExportFiles.partialURL()
    defer { try? FileManager.default.removeItem(at: partial) }
    let writer = try AVAssetWriter(outputURL: partial, fileType: .mp4)
    writer.shouldOptimizeForNetworkUse = true
    let videoInput = AVAssetWriterInput(mediaType: .video, outputSettings: videoSettings(fps: request.maxFrameRate > 0 ? min(fps, request.maxFrameRate) : fps))
    videoInput.expectsMediaDataInRealTime = false
    writer.add(videoInput)
    if let audio { writer.add(audio.1) }

    if isCancelled { throw montraError(.cancelled, "export cancelled") }

    guard writer.startWriting() else { throw writerError(writer) }
    guard reader.startReading() else {
      writer.cancelWriting()
      throw montraError(.unsupportedFormat, "cannot read media: \(reader.error?.localizedDescription ?? "unknown")")
    }
    writer.startSession(atSourceTime: readRange.start)

    let total = readRange.duration.seconds
    let interval = request.maxFrameRate > 0 ? 1 / request.maxFrameRate : 0
    async let videoDone: Void = pump(videoInput, from: videoOutput, label: "video", interval: interval) { [onProgress] sample in
      let elapsed = CMSampleBufferGetPresentationTimeStamp(sample).seconds - readRange.start.seconds
      if total > 0 { onProgress(elapsed / total) }
    }
    async let audioDone: Void = pump(audio?.1, from: audio?.0, label: "audio", onSample: nil)
    _ = await (videoDone, audioDone)

    if isCancelled {
      reader.cancelReading()
      writer.cancelWriting()
      throw montraError(.cancelled, "export cancelled")
    }
    // A failed writer makes the pumps stop early; finishWriting on it raises an Objective-C exception.
    if writer.status == .failed {
      reader.cancelReading()
      throw writerError(writer)
    }
    if reader.status == .failed {
      writer.cancelWriting()
      throw montraError(.unsupportedFormat, "cannot read media: \(reader.error?.localizedDescription ?? "unknown")")
    }
    await writer.finishWriting()
    guard writer.status == .completed else { throw writerError(writer) }
    return try await ExportFiles.publish(partial: partial, name: name, passthrough: false)
  }

  // Copies samples until the output is drained, the writer refuses one, or the export is cancelled.
  private func pump(
    _ input: AVAssetWriterInput?, from output: AVAssetReaderOutput?, label: String, interval: Double = 0,
    onSample: ((CMSampleBuffer) -> Void)?
  ) async {
    guard let input, let output else { return }
    let queue = DispatchQueue(label: "montra.transcode.\(label)")
    await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
      var finished = false
      var due = -Double.infinity
      input.requestMediaDataWhenReady(on: queue) { [self] in
        guard !finished else { return }
        while input.isReadyForMoreMediaData {
          let sample = isCancelled ? nil : output.copyNextSampleBuffer()
          // One frame per interval on a fixed grid, so the average rate matches the cap; the grid restarts
          // after a gap so a later burst is not let through.
          if interval > 0, let sample {
            let t = CMSampleBufferGetPresentationTimeStamp(sample).seconds
            if t < due - 0.001 { continue }
            due += interval
            if !(due > t) { due = t + interval }
          }
          let appended = sample.map { input.append($0) } ?? false
          if let sample, appended {
            onSample?(sample)
            continue
          }
          finished = true
          // A refused append means the writer failed; marking its input finished would raise.
          if sample == nil { input.markAsFinished() }
          continuation.resume()
          return
        }
      }
    }
  }

  private func retimed(
    asset: AVAsset, video: AVAssetTrack, audio: AVAssetTrack?, range: CMTimeRange
  ) async throws -> (AVAsset, AVAssetTrack, AVAssetTrack?, CMTimeRange) {
    let speed = request.speed
    guard speed.isFinite, speed > 0, speed != 1 else { return (asset, video, audio, range) }
    let composition = AVMutableComposition()
    guard
      let videoOut = composition.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid)
    else { throw montraError(.encoderFailed, "cannot build the speed composition") }
    try videoOut.insertTimeRange(range, of: video, at: .zero)
    videoOut.preferredTransform = try await video.load(.preferredTransform)
    var audioOut: AVMutableCompositionTrack?
    if let audio {
      audioOut = composition.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)
      try audioOut?.insertTimeRange(range, of: audio, at: .zero)
    }
    let scaled = CMTimeMultiplyByFloat64(range.duration, multiplier: 1 / speed)
    composition.scaleTimeRange(CMTimeRange(start: .zero, duration: range.duration), toDuration: scaled)
    return (composition, videoOut, audioOut, CMTimeRange(start: .zero, duration: scaled))
  }

  private func makeComposition(asset: AVAsset, frameDuration: CMTime) -> AVVideoComposition {
    let request = self.request
    let size = CGSize(width: request.width, height: request.height)
    let crop = CGRect(x: request.cropX, y: request.cropY, width: request.cropWidth, height: request.cropHeight)
    let composition = AVMutableVideoComposition(asset: asset) { frame in
      let image = Framing.apply(
        frame.sourceImage, crop: crop, rotation: request.rotation, flipH: request.flipH, flipV: request.flipV,
        size: size, straighten: request.straighten)
      frame.finish(with: ColorAdjust.apply(image, request.colorMatrix), context: nil)
    }
    composition.renderSize = size
    composition.frameDuration = frameDuration
    // Rendering an HDR source into BT.709 is what tone-maps it.
    let color = colorProperties
    composition.colorPrimaries = color[AVVideoColorPrimariesKey]
    composition.colorTransferFunction = color[AVVideoTransferFunctionKey]
    composition.colorYCbCrMatrix = color[AVVideoYCbCrMatrixKey]
    return composition
  }

  private func videoSettings(fps: Double) -> [String: Any] {
    var compression: [String: Any] = [
      AVVideoAverageBitRateKey: request.videoBitrate,
      AVVideoExpectedSourceFrameRateKey: fps,
      AVVideoMaxKeyFrameIntervalDurationKey: 2,
    ]
    if request.codec == .h264 { compression[AVVideoProfileLevelKey] = AVVideoProfileLevelH264HighAutoLevel }
    if request.keepHDR { compression[AVVideoProfileLevelKey] = kVTProfileLevel_HEVC_Main10_AutoLevel as String }
    return [
      AVVideoCodecKey: request.codec == .hevc ? AVVideoCodecType.hevc : AVVideoCodecType.h264,
      AVVideoWidthKey: request.width,
      AVVideoHeightKey: request.height,
      AVVideoCompressionPropertiesKey: compression,
      AVVideoColorPropertiesKey: colorProperties,
    ]
  }

  private var colorProperties: [String: String] {
    request.keepHDR
      ? [
        AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_2020,
        AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_2100_HLG,
        AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_2020,
      ]
      : [
        AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
        AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
        AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2,
      ]
  }

  // Decode to PCM and re-encode as AAC; at most stereo, at 44.1 or 48 kHz.
  private func makeAudio(track: AVAssetTrack) async throws -> (AVAssetReaderOutput, AVAssetWriterInput) {
    let format = try await track.load(.formatDescriptions).first
    let description = format.flatMap { CMAudioFormatDescriptionGetStreamBasicDescription($0)?.pointee }
    // The AAC encoder rejects 128 kbps at low rates such as HE-AAC's 22.05 kHz core; the reader resamples.
    let sampleRate: Double = (description?.mSampleRate ?? 0) >= 48_000 ? 48_000 : 44_100
    let channels = min(2, max(1, Int(description?.mChannelsPerFrame ?? 2)))
    let output = AVAssetReaderAudioMixOutput(
      audioTracks: [track],
      audioSettings: [
        AVFormatIDKey: kAudioFormatLinearPCM,
        AVSampleRateKey: sampleRate,
        AVNumberOfChannelsKey: channels,
      ])
    output.alwaysCopiesSampleData = false
    // Keeps the pitch when the speed composition stretches or squeezes the audio.
    output.audioTimePitchAlgorithm = .spectral
    let input = AVAssetWriterInput(
      mediaType: .audio,
      outputSettings: [
        AVFormatIDKey: kAudioFormatMPEG4AAC,
        AVSampleRateKey: sampleRate,
        AVNumberOfChannelsKey: channels,
        AVEncoderBitRateKey: Self.audioBitrate,
      ])
    input.expectsMediaDataInRealTime = false
    return (output, input)
  }

  private func writerError(_ writer: AVAssetWriter) -> Error {
    let error = writer.error as NSError?
    if error?.code == AVError.diskFull.rawValue { return montraError(.insufficientStorage, "disk full") }
    return montraError(.encoderFailed, "encoder failed: \(error?.localizedDescription ?? "unknown")")
  }
}
