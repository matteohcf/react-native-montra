import AVFoundation
import NitroModules
import UIKit

// Plays one clip in a loop inside its trim range. Geometry comes precomputed from TS (previewLayout): a clip
// rect that bounds the output frame, and an affine transform from the upright source's unit square into it.
// AVPlayerLayer already renders the source upright, so the transform applies on top of that.
// Props arrive and are applied on the main thread.
final class HybridMediaPreview: HybridMediaPreviewSpec {
  var uri = ""
  var startMs = 0.0
  var endMs = 0.0
  var muted = false
  var paused = true
  var speed = 1.0
  var clipX = 0.0
  var clipY = 0.0
  var clipWidth = 0.0
  var clipHeight = 0.0
  var transform: [Double] = [1, 0, 0, 1, 0, 0]
  var colorMatrix: [Double] = []
  var onReady: ((Double) -> Void)?
  var onTimeUpdate: ((Double) -> Void)?
  var onError: ((String) -> Void)?

  let view = WindowObservingView()
  private let clipView = UIView()
  private let playerLayer = AVPlayerLayer()
  private let player = AVQueuePlayer()
  private var looper: AVPlayerLooper?
  private var loaded: (uri: String, startMs: Double, endMs: Double)?
  private var range = CMTimeRange.zero
  private var asset: AVAsset?
  private var isHDR = false
  private var appliedMatrix: [Double] = []
  private var durationMs = 0.0
  private var loadTask: Task<Void, Never>?
  private var timeObserver: Any?
  private var observations: [NSKeyValueObservation] = []
  // A seek can arrive just before a new range reloads the item; the reloaded item goes back to it.
  private var lastSeekMs: Double?

  override init() {
    super.init()
    view.clipsToBounds = true
    clipView.clipsToBounds = true
    view.addSubview(clipView)
    playerLayer.player = player
    playerLayer.videoGravity = .resize
    playerLayer.anchorPoint = .zero
    clipView.layer.addSublayer(playerLayer)
    // onDropView is not called when the view unmounts (not recyclable, and RN builds without
    // ENABLE_RCT_COMPONENT_VIEW_INVALIDATE), and a JS ref keeps this object alive: stop playing off-window.
    view.onWindowChange = { [weak self] in self?.applyPaused() }
    timeObserver = player.addPeriodicTimeObserver(
      forInterval: CMTime(value: 1, timescale: 4), queue: .main
    ) { [weak self] time in
      guard let self, self.player.currentItem?.status == .readyToPlay, time.isNumeric else { return }
      self.onTimeUpdate?(time.seconds * 1000)
    }
  }

  func afterUpdate() {
    applyLayout()
    player.isMuted = muted
    if loaded?.uri != uri || loaded?.startMs != startMs || loaded?.endMs != endMs {
      load()
    } else {
      applyPaused()
      if appliedMatrix != colorMatrix { applyColor() }
    }
  }

  func onDropView() {
    loadTask?.cancel()
    observations = []
    looper?.disableLooping()
    looper = nil
    player.pause()
    player.removeAllItems()
    if let timeObserver { player.removeTimeObserver(timeObserver) }
    timeObserver = nil
    loaded = nil
  }

  func seek(timeMs: Double, exact: Bool) throws -> Promise<Void> {
    let promise = Promise<Void>()
    DispatchQueue.main.async { [self] in
      lastSeekMs = timeMs
      guard player.currentItem != nil else {
        promise.reject(withError: montraError(.unsupportedOperation, "seek before the preview is ready"))
        return
      }
      // At the range end the looper item counts as finished and shows no frame; stop just before it.
      seekInRange(timeMs, exact: exact) { promise.resolve(withResult: ()) }
    }
    return promise
  }

  private func seekInRange(_ timeMs: Double, exact: Bool, completion: @escaping () -> Void = {}) {
    // At the range end the looper item counts as finished and shows no frame; stop just before it.
    let startMs = range.start.seconds * 1000
    let ms = min(max(timeMs, startMs), max(startMs, range.end.seconds * 1000 - 10))
    let tolerance = exact ? CMTime.zero : .positiveInfinity
    player.seek(
      to: CMTime(value: CMTimeValue(ms), timescale: 1000), toleranceBefore: tolerance, toleranceAfter: tolerance
    ) { _ in completion() }
  }

  private func applyLayout() {
    clipView.frame = CGRect(x: clipX, y: clipY, width: clipWidth, height: clipHeight)
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    playerLayer.position = .zero
    playerLayer.bounds = CGRect(x: 0, y: 0, width: clipWidth, height: clipHeight)
    if clipWidth > 0, clipHeight > 0, transform.count == 6 {
      let t = transform.map { CGFloat($0) }
      // Layer points → upright unit square → clip points.
      playerLayer.setAffineTransform(
        CGAffineTransform(scaleX: 1 / clipWidth, y: 1 / clipHeight)
          .concatenating(CGAffineTransform(a: t[0], b: t[1], c: t[2], d: t[3], tx: t[4], ty: t[5])))
      playerLayer.isHidden = false
    } else {
      playerLayer.isHidden = true
    }
    CATransaction.commit()
  }

  private func applyPaused() {
    // Playback moves past the last seek; a reload must not jump back to it.
    if !paused { lastSeekMs = nil }
    let rate = Float(speed.isFinite && speed > 0 ? speed : 1)
    // Setting a non-zero rate plays; play() would reset it to 1 on every prop update.
    if paused || view.window == nil || looper?.status != .ready { player.pause() } else if player.rate != rate { player.rate = rate }
  }

  private func load() {
    if loaded?.uri != uri { lastSeekMs = nil }
    let source = (uri: uri, startMs: startMs, endMs: endMs)
    loaded = source
    loadTask?.cancel()
    observations = []
    looper?.disableLooping()
    looper = nil
    player.removeAllItems()
    loadTask = Task { @MainActor [weak self] in
      do {
        let asset = try await SourceResolver.resolve(source.uri, allowNetwork: false).asset
        let duration = try await asset.load(.duration)
        let formats = try await asset.loadTracks(withMediaType: .video).first?.load(.formatDescriptions) ?? []
        guard let self, !Task.isCancelled else { return }
        let start = CMTime(value: CMTimeValue(max(0, source.startMs)), timescale: 1000)
        let end = CMTimeMinimum(CMTime(value: CMTimeValue(min(source.endMs, 1e12)), timescale: 1000), duration)
        self.range = CMTimeRange(start: start, end: end)
        self.durationMs = duration.seconds * 1000
        self.asset = asset
        self.isHDR = formats.contains(where: Probe.isHDR)
        self.appliedMatrix = self.colorMatrix
        let item = AVPlayerItem(asset: asset)
        item.videoComposition = Self.composition(asset, self.colorMatrix, hdr: self.isHDR)
        self.observe(AVPlayerLooper(player: self.player, templateItem: item, timeRange: self.range))
      } catch {
        guard let self, !Task.isCancelled else { return }
        self.onError?(Self.message(montraError(orWrap: error, as: .unsupportedFormat, "cannot open media")))
      }
    }
  }

  private func observe(_ looper: AVPlayerLooper) {
    self.looper = looper
    var announced = false
    let readyIfDisplayed = { [weak self] in
      guard let self, !announced, self.looper === looper, looper.status == .ready, self.playerLayer.isReadyForDisplay
      else { return }
      announced = true
      self.applyPaused()
      if self.paused, let ms = self.lastSeekMs { self.seekInRange(ms, exact: true) }
      self.onReady?(self.durationMs)
    }
    observations = [
      looper.observe(\.status, options: [.initial, .new]) { [weak self] looper, _ in
        DispatchQueue.main.async {
          guard let self, self.looper === looper else { return }
          if looper.status == .failed {
            let error = looper.error.map { montraError(orWrap: $0, as: .unsupportedFormat, "cannot play media") }
            self.onError?(Self.message(error ?? montraError(.unsupportedFormat, "cannot play media")))
          } else {
            self.applyPaused()
            readyIfDisplayed()
          }
        }
      },
      playerLayer.observe(\.isReadyForDisplay, options: [.initial, .new]) { _, _ in
        DispatchQueue.main.async { readyIfDisplayed() }
      },
    ]
  }

  // The looper plays copies of the template item, so a new matrix goes on each of them.
  private func applyColor() {
    appliedMatrix = colorMatrix
    guard let asset else { return }
    let composition = Self.composition(asset, colorMatrix, hdr: isHDR)
    for item in player.items() { item.videoComposition = composition }
    // A paused item keeps showing the old frame until it renders again.
    if player.rate == 0 { player.seek(to: player.currentTime(), toleranceBefore: .zero, toleranceAfter: .zero) }
  }

  private static func composition(_ asset: AVAsset, _ m: [Double], hdr: Bool) -> AVVideoComposition? {
    guard m.count == 20 || hdr else { return nil }
    let composition = AVMutableVideoComposition(asset: asset) { request in
      request.finish(with: ColorAdjust.apply(request.sourceImage, m), context: nil)
    }
    // Rendered into BT.709, HDR is tone-mapped like the default export; left alone the player shows it
    // as SDR-clipped or EDR, and the first adjustment would visibly change its brightness.
    if hdr {
      composition.colorPrimaries = AVVideoColorPrimaries_ITU_R_709_2
      composition.colorTransferFunction = AVVideoTransferFunction_ITU_R_709_2
      composition.colorYCbCrMatrix = AVVideoYCbCrMatrix_ITU_R_709_2
    }
    return composition
  }

  private static func message(_ error: Error) -> String {
    if case RuntimeError.error(let message) = error { return message }
    return "montra/UNSUPPORTED_FORMAT: \(error.localizedDescription)"
  }
}

final class WindowObservingView: UIView {
  var onWindowChange: (() -> Void)?

  override func didMoveToWindow() {
    super.didMoveToWindow()
    onWindowChange?()
  }
}
