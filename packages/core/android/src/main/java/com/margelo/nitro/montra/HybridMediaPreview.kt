package com.margelo.nitro.montra

import android.annotation.SuppressLint
import android.graphics.Matrix
import android.graphics.Paint
import android.media.MediaMetadataRetriever
import android.os.Handler
import android.os.Looper
import android.view.TextureView
import android.widget.FrameLayout
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.VideoSize
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.SeekParameters
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.uimanager.ThemedReactContext
import com.margelo.nitro.core.Promise
import java.util.concurrent.Executors

// Plays one clip in a loop inside its trim range. Geometry comes precomputed from TS (previewLayout): a clip
// rect that bounds the output frame, and an affine transform from the upright source's unit square into it.
// The TextureView shows the upright frame stretched to its bounds; setTransform maps that onto the clip.
// Props, layout and the player all live on the main thread.
@SuppressLint("ViewConstructor")
class HybridMediaPreview(private val context: ThemedReactContext) : HybridMediaPreviewSpec() {
  override var uri = ""
  override var startMs = 0.0
  override var endMs = 0.0
  override var muted = false
  override var paused = true
  override var speed = 1.0
  override var clipX = 0.0
  override var clipY = 0.0
  override var clipWidth = 0.0
  override var clipHeight = 0.0
  override var transform = doubleArrayOf(1.0, 0.0, 0.0, 1.0, 0.0, 0.0)
  override var colorMatrix = doubleArrayOf()
  private var appliedMatrix = doubleArrayOf()
  override var onReady: ((Double) -> Unit)? = null
  override var onTimeUpdate: ((Double) -> Unit)? = null
  override var onError: ((String) -> Unit)? = null

  private val main = Handler(Looper.getMainLooper())
  private val textureView = TextureView(context)
  private val clipView = FrameLayout(context).apply { addView(textureView) }

  // React Native does not lay out children of native views, so this one positions them itself.
  override val view = object : FrameLayout(context) {
    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) = layoutClip()
  }.apply { addView(clipView) }

  private val player = ExoPlayer.Builder(context).build().apply {
    repeatMode = Player.REPEAT_MODE_ONE
    setVideoTextureView(textureView)
    addListener(object : Player.Listener {
      override fun onRenderedFirstFrame() {
        // The texture can reset its transform when the surface or frame size changes (seen on Android 15).
        layoutClip()
        if (readyAnnounced) return
        readyAnnounced = true
        onReady?.invoke(durationMs)
      }

      override fun onPlayerError(error: PlaybackException) {
        val code = when (error.errorCode) {
          PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND -> MontraException.SOURCE_NOT_FOUND
          PlaybackException.ERROR_CODE_IO_NO_PERMISSION -> MontraException.PERMISSION_DENIED
          else -> MontraException.UNSUPPORTED_FORMAT
        }
        onError?.invoke("montra/$code: cannot play media: ${error.errorCodeName}")
      }

      override fun onVideoSizeChanged(videoSize: VideoSize) = layoutClip()

      // A paused player shows nothing on a texture created after its first frame (seen on Android 15, when the
      // clip is laid out late); seeking in place renders the frame again.
      override fun onSurfaceSizeChanged(width: Int, height: Int) {
        val p = this@apply
        if (width <= 0 || height <= 0 || p.playWhenReady || p.mediaItemCount == 0) return
        p.setSeekParameters(SeekParameters.EXACT)
        p.seekTo(p.currentPosition)
      }

      override fun onPositionDiscontinuity(old: Player.PositionInfo, new: Player.PositionInfo, reason: Int) {
        if (reason == Player.DISCONTINUITY_REASON_SEEK) reportTime()
      }
    })
  }

  private var loaded: Triple<String, Double, Double>? = null
  private var generation = 0
  private var durationMs = 0.0
  private var readyAnnounced = false
  private var lastSeekMs: Double? = null
  private var dropped = false

  private val ticker = object : Runnable {
    override fun run() {
      if (dropped) return
      if (player.isPlaying) reportTime()
      main.postDelayed(this, 250)
    }
  }

  // iOS suspends playback in the background; ExoPlayer would keep playing sound.
  private val lifecycle = object : LifecycleEventListener {
    override fun onHostPause() {
      player.playWhenReady = false
    }

    override fun onHostResume() {
      player.playWhenReady = !paused
    }

    override fun onHostDestroy() = Unit
  }

  init {
    main.post(ticker)
    context.addLifecycleEventListener(lifecycle)
  }

  override fun afterUpdate() {
    layoutClip()
    if (!appliedMatrix.contentEquals(colorMatrix)) {
      appliedMatrix = colorMatrix
      textureView.setLayerPaint(ColorAdjust.filter(colorMatrix)?.let { Paint().apply { colorFilter = it } })
    }
    player.volume = if (muted) 0f else 1f
    if (!paused) lastSeekMs = null
    player.playWhenReady = !paused
    val rate = if (speed.isFinite() && speed > 0) speed.toFloat() else 1f
    if (player.playbackParameters.speed != rate) player.setPlaybackSpeed(rate)
    if (loaded != Triple(uri, startMs, endMs)) load()
  }

  override fun onDropView() {
    dropped = true
    generation++
    main.removeCallbacks(ticker)
    context.removeLifecycleEventListener(lifecycle)
    player.release()
  }

  override fun seek(timeMs: Double, exact: Boolean): Promise<Unit> {
    val promise = Promise<Unit>()
    main.post {
      // A trim change reloads the clip; a paused preview then returns to this frame, as the user last saw it.
      lastSeekMs = timeMs
      if (dropped || player.mediaItemCount == 0) {
        promise.reject(MontraException("UNSUPPORTED_OPERATION", "seek before the preview is ready"))
        return@post
      }
      seekInRange(timeMs, exact)
      promise.resolve(Unit)
    }
    return promise
  }

  private fun seekInRange(timeMs: Double, exact: Boolean) {
    player.setSeekParameters(if (exact) SeekParameters.EXACT else SeekParameters.CLOSEST_SYNC)
    val (_, start, endProp) = loaded ?: return
    val end = if (durationMs > 0) minOf(endProp, durationMs) else endProp
    // The clip end is the repeat point; stop just before it, on the last frame.
    player.seekTo((timeMs.coerceIn(start, maxOf(start, end - 10)) - start).toLong())
  }

  private fun reportTime() {
    val start = loaded?.second ?: return
    onTimeUpdate?.invoke(start + player.currentPosition)
  }

  private fun layoutClip() {
    val density = context.resources.displayMetrics.density
    val l = (clipX * density).toInt()
    val t = (clipY * density).toInt()
    val w = (clipWidth * density).toInt()
    val h = (clipHeight * density).toInt()
    clipView.layout(l, t, l + w, t + h)
    textureView.layout(0, 0, w, h)
    if (w <= 0 || h <= 0 || transform.size != 6) return
    val m = transform
    // Texture pixels → upright unit square → clip points → clip pixels.
    textureView.setTransform(
      Matrix().apply {
        setValues(floatArrayOf(m[0].toFloat(), m[2].toFloat(), m[4].toFloat(), m[1].toFloat(), m[3].toFloat(), m[5].toFloat(), 0f, 0f, 1f))
        preScale(1f / w, 1f / h)
        postScale(density, density)
      },
    )
    // A paused video produces no new frame, so redraw the last one under the new transform.
    textureView.invalidate()
  }

  private fun load() {
    if (loaded?.first != uri) lastSeekMs = null
    val source = Triple(uri, startMs, endMs)
    loaded = source
    val current = ++generation
    readyAnnounced = false
    player.stop()
    player.clearMediaItems()
    loader.execute {
      val result = runCatching {
        val resolved = SourceResolver.resolve(source.first)
        // Not `use`: MediaMetadataRetriever is AutoCloseable only from API 29.
        val retriever = MediaMetadataRetriever()
        try {
          retriever.setDataSource(Paths.context, resolved.uri)
          retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toDoubleOrNull() ?: 0.0
        } finally {
          retriever.release()
        } to resolved
      }
      main.post {
        if (current != generation) return@post
        result.fold(
          onSuccess = { (duration, resolved) ->
            durationMs = duration
            val clipping = MediaItem.ClippingConfiguration.Builder()
              .setStartPositionMs(source.second.toLong().coerceAtLeast(0))
              .setEndPositionMs(
                // Without duration metadata, play to the end rather than clip to an empty window.
                if (duration > 0) minOf(source.third, duration).toLong() else C.TIME_END_OF_SOURCE,
              )
              .build()
            player.setMediaItem(MediaItem.Builder().setUri(resolved.uri).setClippingConfiguration(clipping).build())
            player.prepare()
            if (paused) lastSeekMs?.let { seekInRange(it, exact = true) }
          },
          onFailure = { e ->
            val message = (e as? MontraException)?.message ?: "montra/UNSUPPORTED_FORMAT: cannot open media: ${e.message}"
            onError?.invoke(message)
          },
        )
      }
    }
  }

  private companion object {
    // One thread for all previews: a slow content:// provider delays other previews' loads, not playback.
    val loader = Executors.newSingleThreadExecutor()
  }
}
